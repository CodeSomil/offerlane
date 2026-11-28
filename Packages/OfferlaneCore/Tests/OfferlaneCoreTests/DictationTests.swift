import XCTest
@testable import OfferlaneCore

/// The dictation start/stop races (P5.6 review M3): the microphone never turns on after the user stopped.
@MainActor final class DictationTests: XCTestCase {
    /// A permission prompt the test answers when it chooses.
    final class Prompt {
        var waiting: CheckedContinuation<String?, Never>?
        var asked = 0
        func ask() async -> String? { asked += 1; return await withCheckedContinuation { waiting = $0 } }
        func answer(_ no: String? = nil) { waiting?.resume(returning: no); waiting = nil }
    }
    /// A fake microphone: counts opens and closes, and hands the test the recognition callback.
    final class Mic {
        var opened = 0, closed = 0
        var on: (@MainActor @Sendable (String?, Bool) -> Void)?
        var fail: Error?
    }

    private func make(_ prompts: [Prompt], _ mic: Mic, check: String? = nil) -> Dictation {
        Dictation(.init(check: { check }, permits: prompts.map { p in { await p.ask() } }, open: { on in
            if let e = mic.fail { throw e }
            mic.opened += 1; mic.on = on
            return { mic.closed += 1 }
        }))
    }
    /// Lets the start task run up to its next await.
    private func settle() async { for _ in 0..<20 { await Task.yield() } }

    func testStopWhileAPromptIsOpenNeverTurnsTheMicrophoneOn() async {
        let speech = Prompt(), mic = Prompt(), m = Mic(), d = make([speech, mic], m)
        d.toggle { _ in }
        await settle()
        XCTAssertEqual(speech.asked, 1)
        d.stop()  // the user leaves the view while the speech prompt is up
        speech.answer()
        await settle()
        XCTAssertEqual(mic.asked, 0, "no second prompt after a stop")
        XCTAssertEqual(m.opened, 0)
        XCTAssertFalse(d.listening)
        XCTAssertNil(d.problem)
    }

    func testASecondClickDuringThePromptCancelsInsteadOfStartingTwice() async {
        let p = Prompt(), m = Mic(), d = make([p], m)
        d.toggle { _ in }
        await settle()
        d.toggle { _ in }  // second click on "Dictate Answer" while the prompt is up
        p.answer()
        await settle()
        XCTAssertEqual(p.asked, 1)
        XCTAssertEqual(m.opened, 0)
        XCTAssertFalse(d.listening)
        // A fresh click afterwards starts normally.
        d.toggle { _ in }
        await settle()
        p.answer()
        await settle()
        XCTAssertEqual(m.opened, 1)
        XCTAssertTrue(d.listening)
    }

    func testAllowedThenHeardThenEnded() async {
        let p = Prompt(), m = Mic(), d = make([p], m)
        var heard: [String] = []
        d.toggle { heard.append($0) }
        await settle()
        p.answer()
        await settle()
        XCTAssertTrue(d.listening)
        m.on?("I ran", false); m.on?("I ran the test", false)
        XCTAssertEqual(heard, ["I ran", "I ran the test"])
        m.on?(nil, true)
        XCTAssertFalse(d.listening)
        XCTAssertEqual(m.closed, 1)
        m.on?("late words", false)  // a callback after the take ended is ignored
        XCTAssertEqual(heard.count, 2)
    }

    func testStopWhileListeningClosesAndIgnoresLaterCallbacks() async {
        let p = Prompt(), m = Mic(), d = make([p], m)
        var heard: [String] = []
        d.toggle { heard.append($0) }
        await settle(); p.answer(); await settle()
        d.toggle { heard.append($0) }  // "Stop Dictating"
        XCTAssertFalse(d.listening)
        XCTAssertEqual(m.closed, 1)
        m.on?("after stop", false)
        XCTAssertEqual(heard, [])
    }

    func testRefusalsSayWhyAndNeverOpen() async {
        let p = Prompt(), m = Mic()
        let unsupported = make([p], m, check: "Not on this Mac.")
        unsupported.toggle { _ in }
        await settle()
        XCTAssertEqual(unsupported.problem, "Not on this Mac.")
        XCTAssertEqual(p.asked, 0, "no prompt when the Mac can't do it anyway")

        let denied = make([p], m)
        denied.toggle { _ in }
        await settle(); p.answer("Speech recognition is off."); await settle()
        XCTAssertEqual(denied.problem, "Speech recognition is off.")
        XCTAssertFalse(denied.listening)

        m.fail = Dictation.Refusal("Couldn't start the microphone.")
        let broken = make([p], m)
        broken.toggle { _ in }
        await settle(); p.answer(); await settle()
        XCTAssertEqual(broken.problem, "Couldn't start the microphone.")
        XCTAssertEqual(m.opened, 0)
        XCTAssertFalse(broken.listening)
    }

    func testAMicrophoneThatEndsWhileOpeningIsClosed() async {
        let d = Dictation(.init(check: { nil }, permits: [], open: { on in on("all at once", true); return {} }))
        var heard: [String] = []
        d.toggle { heard.append($0) }
        await settle()
        XCTAssertEqual(heard, ["all at once"])
        XCTAssertFalse(d.listening)
    }
}
