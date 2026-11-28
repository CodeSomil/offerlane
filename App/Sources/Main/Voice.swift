import AVFoundation
import OfferlaneCore
import Speech

/// Voice for the mock interview (v4 P5.2, H1): the question is read aloud with the system voice, and the answer is dictated with
/// on-device recognition only. Audio never leaves the Mac and is never stored. Without on-device support the user types.
/// Start/stop (and its races) live in OfferlaneCore `Dictation`; this file supplies the real speech and microphone steps.
@MainActor final class Voice: ObservableObject {
    private let synth = AVSpeechSynthesizer()
    /// UI tests: no microphone or permission prompts; dictation "hears" this line.
    static let fakeHeard = "I ran the pricing test for two weeks and shared the result."

    /// Reads `text` aloud; a second press while it's speaking stops it.
    func speak(_ text: String) {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate); return }
        guard !text.isEmpty, !AppModel.isUITest else { return }
        synth.speak(AVSpeechUtterance(string: text))
    }

    static func dictation() -> Dictation {
        Dictation(AppModel.isUITest ? .init(check: { nil }, permits: [], open: { on in on(fakeHeard, true); return {} }) : live)
    }

    private static func recognizer() -> SFSpeechRecognizer? { SFSpeechRecognizer(locale: .current) ?? SFSpeechRecognizer() }

    private static let live = Dictation.Steps(
        check: {
            guard let rec = recognizer(), rec.isAvailable else { return "Dictation isn't available for your language right now. Type your answer instead." }
            guard rec.supportsOnDeviceRecognition else {
                return "This Mac can't recognise speech on the device for your language, and Offerlane never sends your voice anywhere. Type your answer instead."
            }
            return nil
        },
        permits: [
            { await speechAllowed() ? nil : "Speech recognition is off for Offerlane. Turn it on in System Settings → Privacy & Security → Speech Recognition, or type your answer." },
            { await AVCaptureDevice.requestAccess(for: .audio) ? nil : "Offerlane can't use the microphone. Turn it on in System Settings → Privacy & Security → Microphone, or type your answer." },
        ],
        open: { on in
            guard let rec = recognizer(), rec.isAvailable, rec.supportsOnDeviceRecognition else {
                throw Dictation.Refusal("Dictation isn't available for your language right now. Type your answer instead.")
            }
            let req = SFSpeechAudioBufferRecognitionRequest()
            req.requiresOnDeviceRecognition = true  // H1: never Apple's servers
            req.shouldReportPartialResults = true
            let engine = AVAudioEngine()
            tap(engine.inputNode, into: req)
            engine.prepare()
            do { try engine.start() } catch {
                engine.inputNode.removeTap(onBus: 0)
                throw Dictation.Refusal("Couldn't start the microphone (\(error.localizedDescription)). Type your answer instead.")
            }
            let task = rec.recognitionTask(with: req, resultHandler: handler(on))
            return { engine.stop(); engine.inputNode.removeTap(onBus: 0); req.endAudio(); task.finish() }
        })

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
