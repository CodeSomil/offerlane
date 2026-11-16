import Foundation
import OfferlaneAPI
import OfferlaneCore

// Shared by the Mac app and the iOS companion (project.yml lists App/Shared in both).
/// The sync engine's wire, on the generated API client.
struct HTTPSyncRemote: SyncRemote {
    let http: SyncHTTP
    func me() async throws -> String { try await http.me() }
    func get(_ kind: String) async throws -> SyncBlob? {
        try await http.get(kind).map { SyncBlob(version: $0.version, keyId: $0.keyId, ciphertext: $0.ciphertext) }
    }
    func put(_ kind: String, expected: Int?, keyId: String, ciphertext: Data) async throws -> SyncPut {
        switch try await http.put(kind, expected: expected, keyId: keyId, ciphertext: ciphertext) {
        case .ok(let v): .ok(version: v)
        case .conflict: .conflict
        }
    }
}
