#if DEBUG
import CryptoKit
import Foundation
import OfferlaneCore

/// UI tests only (OFFERLANE_PHONE_FAKE=1, DEBUG builds): a signed-in account with sync on, an in-memory server, a fixed
/// search answer and data in a fresh temp folder. Nothing here reaches the network or the real Keychain items.
enum FakeBackend {
    final class Server: SyncRemote, @unchecked Sendable {  // one test process, one main-actor caller
        var blobs: [String: SyncBlob] = [:]
        func me() async throws -> String { "phone-test" }
        func get(_ kind: String) async throws -> SyncBlob? { blobs[kind] }
        func put(_ kind: String, expected: Int?, keyId: String, ciphertext: Data) async throws -> SyncPut {
            guard blobs[kind]?.version == expected else { return .conflict }
            let v = (expected ?? 0) + 1
            blobs[kind] = .init(version: v, keyId: keyId, ciphertext: ciphertext)
            return .ok(version: v)
        }
    }

    @MainActor static func model() -> PhoneModel {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("offerlane-phone-\(UUID().uuidString)")
        let local = FileSyncLocal(folder: folder)
        var content = ResumeContent(); content.suggestedTitles = ["Product Designer"]; content.topSkills = ["Figma", "Research"]
        var p = Profile(); p.personal.city = "London"
        let quiet = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-20 * 86400))
        _ = try? local.update("profile") { _ in StoreSyncLocal.json(p) }
        _ = try? local.update("resumes") { _ in StoreSyncLocal.json(ResumeVersion(name: "main", label: "Main", isDefault: true, content: content, sourceText: "", sourceFile: "")) }
        if TestHooks.env["OFFERLANE_PHONE_EMPTY"] != "1" {
            _ = try? local.update("applications") { _ in
                ["quiet": ["job": ["id": "quiet", "company": "Northwind", "title": "UX Researcher"], "status": "applied", "score": 60, "created": quiet, "updated": quiet]]
            }
        }
        let server = Server()
        let keychain = Keychain(service: "com.somilmanke.Offerlane.phone-uitest-\(UUID().uuidString)", protection: .dataProtection)
        let session = CloudSession(token: "fake", sub: "phone-test", expires: Date().addingTimeInterval(86400))
        try? keychain.set(String(decoding: (try? JSONEncoder().encode(session)) ?? Data(), as: UTF8.self), account: PhoneModel.sessionAccount)
        let jobs = [("a", "Accountant", ""), ("b", "Product Designer", "figma and research every day"), ("c", "Senior Product Designer", "figma")].map {
            Companion.job(id: $0.0, company: "Acme", title: $0.1, location: "London", url: "https://acme.test/\($0.0)", applyUrl: "",
                          ats: "greenhouse", posted: Dates.today(), description: $0.2)
        }
        // Sync already on and the recovery key saved: an account key here and the state that names it.
        try? keychain.save(SymmetricKey(size: .bits256), userId: "phone-test")
        try? local.saveState(SyncState(userId: "phone-test", keyId: "fake-key"))
        return PhoneModel(local: local, keychain: keychain, backend: Backend(
            signIn: { session }, remote: { _ in server }, search: { _, _ in jobs }))
    }
}
#endif
