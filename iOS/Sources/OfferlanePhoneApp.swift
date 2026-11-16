import AuthenticationServices
import OfferlaneCore
import SwiftUI

@main
struct OfferlanePhoneApp: App {
    @State private var model = PhoneModel.make()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootTabs().environment(model)
                .task { await model.check(); await Reminders.refresh(model) }
        }
        .onChange(of: scenePhase) { _, p in if p == .background { Reminders.scheduleBackgroundRefresh() } }
        .backgroundTask(.appRefresh(Reminders.refreshTask)) { await Reminders.backgroundRefresh(model) }
    }
}

extension PhoneModel {
    static func make() -> PhoneModel {
        #if DEBUG
        if TestHooks.env["OFFERLANE_PHONE_FAKE"] == "1" { return FakeBackend.model() }
        #endif
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Offerlane")
        // Data-protection Keychain, this device only, readable after the first unlock (background refresh needs it).
        return PhoneModel(local: FileSyncLocal(folder: folder), keychain: Keychain(protection: .dataProtection),
                          backend: .cloud(CloudConfig.load(), open: { await WebSignIn.shared.open($0) }, close: { WebSignIn.shared.close() }))
    }
}

/// The sign-in page in the system's in-app browser. CloudSignIn waits on its loopback redirect (the app stays in front
/// while the sheet is up, so the listener keeps running); the sheet is closed once the redirect has arrived.
@MainActor
final class WebSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = WebSignIn()
    private var session: ASWebAuthenticationSession?

    func open(_ url: URL) async {
        // The callback scheme is never used: the redirect goes to 127.0.0.1, which CloudSignIn answers itself.
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "offerlane-signin") { _, _ in }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = true  // no shared cookies with Safari
        session = s
        s.start()
    }
    func close() { session?.cancel(); session = nil }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        }
    }
}
