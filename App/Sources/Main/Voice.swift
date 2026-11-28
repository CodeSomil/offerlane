import AVFoundation
import Speech

/// Voice for the mock interview (v4 P5.2, H1): the question is read aloud with the system voice, and the answer is dictated with
/// on-device recognition only. Audio never leaves the Mac and is never stored. Without on-device support the user types.
@MainActor final class Voice: ObservableObject {
    @Published private(set) var listening = false
    @Published var problem: String?
    private let synth = AVSpeechSynthesizer()
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// Bumped by every start and stop, so a start still waiting on a permission prompt gives up once it's stale.
    private var take = 0
    private var starting = false
    /// UI tests: no microphone or permission prompts; dictation "hears" this line.
    static let fakeHeard = "I ran the pricing test for two weeks and shared the result."

    /// Reads `text` aloud; a second press while it's speaking stops it.
    func speak(_ text: String) {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate); return }
        guard !text.isEmpty, !AppModel.isUITest else { return }
        synth.speak(AVSpeechUtterance(string: text))
    }

    /// Starts or stops dictation. `heard` gets this take's whole transcript so far, each time it changes.
    func toggleDictation(heard: @escaping @MainActor (String) -> Void) {
        if listening || starting { stop(); return }
        problem = nil
        if AppModel.isUITest { heard(Self.fakeHeard); return }
        take += 1; starting = true
        let mine = take
        Task { await start(heard, mine) }
    }

    func stop() {
        engine?.stop(); engine?.inputNode.removeTap(onBus: 0); request?.endAudio(); task?.finish()
        engine = nil; request = nil; task = nil; listening = false
        take += 1; starting = false  // a start still waiting on a prompt never turns the microphone on
    }

    private func start(_ heard: @escaping @MainActor (String) -> Void, _ mine: Int) async {
        defer { if mine == take { starting = false } }
        guard let rec = SFSpeechRecognizer(locale: .current) ?? SFSpeechRecognizer(), rec.isAvailable else {
            problem = "Dictation isn't available for your language right now. Type your answer instead."; return
        }
        guard rec.supportsOnDeviceRecognition else {
            problem = "This Mac can't recognise speech on the device for your language, and Offerlane never sends your voice anywhere. Type your answer instead."; return
        }
        let allowed = await Self.speechAllowed()
        guard mine == take else { return }
        guard allowed else {
            problem = "Speech recognition is off for Offerlane. Turn it on in System Settings → Privacy & Security → Speech Recognition, or type your answer."; return
        }
        let mic = await AVCaptureDevice.requestAccess(for: .audio)
        guard mine == take else { return }
        guard mic else {
            problem = "Offerlane can't use the microphone. Turn it on in System Settings → Privacy & Security → Microphone, or type your answer."; return
        }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.requiresOnDeviceRecognition = true  // H1: never Apple's servers
        req.shouldReportPartialResults = true
        let engine = AVAudioEngine()
        Self.tap(engine.inputNode, into: req)
        engine.prepare()
        do { try engine.start() } catch {
            engine.inputNode.removeTap(onBus: 0)
            problem = "Couldn't start the microphone (\(error.localizedDescription)). Type your answer instead."; return
        }
        self.engine = engine; request = req; listening = true
        task = rec.recognitionTask(with: req, resultHandler: Self.handler { [weak self] text, done in
            if let text { heard(text) }
            if done { self?.stop() }
        })
    }

    // Callbacks below run on Speech/audio threads, so they are built outside the main actor and hop back to it.
    nonisolated private static func speechAllowed() async -> Bool {
        await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
    }
    nonisolated private static func tap(_ input: AVAudioInputNode, into req: SFSpeechAudioBufferRecognitionRequest) {
        nonisolated(unsafe) let req = req  // append is documented thread-safe for buffer requests
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { buffer, _ in req.append(buffer) }
    }
    nonisolated private static func handler(_ on: @escaping @MainActor (String?, Bool) -> Void) -> @Sendable (SFSpeechRecognitionResult?, Error?) -> Void {
        { result, error in
            let text = result?.bestTranscription.formattedString, done = error != nil || (result?.isFinal ?? false)
            Task { @MainActor in on(text, done) }
        }
    }
}
