import Combine
import Foundation

/// Start and stop for mock-interview dictation (v4 P5.2, H1), apart from the microphone itself so the races can be tested.
/// A start waits on permission prompts; a stop in that time (the user leaves, changes question, or clicks again) cancels it,
/// so the microphone never turns on with nothing on screen. App/Sources/Main/Voice.swift supplies the real steps.
@MainActor public final class Dictation: ObservableObject {
    /// Why dictation was refused, in words for the user.
    public struct Refusal: Error { public let message: String; public init(_ message: String) { self.message = message } }
    public struct Steps {
        /// Why dictation can't run here (no on-device recognition, say), or nil. Runs before any permission prompt.
        public var check: @MainActor () -> String?
        /// Permission prompts in order; each gives why not, or nil. A stop while one is open cancels the start.
        public var permits: [@MainActor () async -> String?]
        /// Turns the microphone on; `on` gets each transcript and whether recognition ended. Returns how to turn it off.
        public var open: @MainActor (_ on: @escaping @MainActor @Sendable (String?, Bool) -> Void) throws -> @MainActor () -> Void
        public init(check: @escaping @MainActor () -> String?, permits: [@MainActor () async -> String?],
                    open: @escaping @MainActor (_ on: @escaping @MainActor @Sendable (String?, Bool) -> Void) throws -> @MainActor () -> Void) {
            self.check = check; self.permits = permits; self.open = open
        }
    }

    @Published public private(set) var listening = false
    @Published public var problem: String?
    private let steps: Steps
    /// Bumped by every start and stop: a start or a callback from an older take does nothing.
    private var take = 0
    private var starting = false
    private var close: (@MainActor () -> Void)?

    public init(_ steps: Steps) { self.steps = steps }

    /// Starts dictation, or stops it (also while a start is still waiting on a prompt). `heard` gets this take's whole transcript so far.
    public func toggle(heard: @escaping @MainActor (String) -> Void) {
        if listening || starting { stop(); return }
        problem = nil
        if let p = steps.check() { problem = p; return }
        take += 1; starting = true
        let mine = take
        Task { await start(heard, mine) }
    }

    public func stop() {
        take += 1; starting = false
        close?(); close = nil; listening = false
    }

    private func start(_ heard: @escaping @MainActor (String) -> Void, _ mine: Int) async {
        for permit in steps.permits {
            let no = await permit()
            guard mine == take else { return }
            if let no { problem = no; starting = false; return }
        }
        starting = false
        let off: @MainActor () -> Void
        do {
            off = try steps.open { [weak self] text, done in
                guard let self, mine == self.take else { return }
                if let text { heard(text) }
                if done { self.stop() }
            }
        } catch {
            problem = (error as? Refusal)?.message ?? "Couldn't start the microphone (\(error.localizedDescription)). Type your answer instead."
            return
        }
        guard mine == take else { off(); return }  // ended (or stopped) while opening
        close = off; listening = true
    }
}
