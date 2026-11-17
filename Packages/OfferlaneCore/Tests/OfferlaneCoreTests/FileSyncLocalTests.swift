import CryptoKit
import XCTest
@testable import OfferlaneCore

final class FileSyncLocalTests: XCTestCase {
    var dir: URL!
    override func setUp() { dir = FileManager.default.temporaryDirectory.appendingPathComponent("fsl-\(UUID().uuidString)") }
    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    func testKeepsTheWebJSONStateAndBackupsAcrossReopen() throws {
        let a = FileSyncLocal(folder: dir)
        XCTAssertNil(try a.read("profile")); XCTAssertNil(try a.loadState())
        let out = try a.update("applications") { _ in ["j1": ["status": "tailoring", "score": 0.82]] }
        XCTAssertEqual(SyncEngine.canon(out), #"{"j1":{"score":0.82,"status":"tailoring"}}"#)
        try a.saveState(SyncState(userId: "u", keyId: "k"))
        try a.backup("profile", ["name": "old"], saved: "2026-11-16T00:00:00.000Z")
        let b = FileSyncLocal(folder: dir)  // a relaunch reads the same file
        XCTAssertEqual(SyncEngine.canon(try b.read("applications")), SyncEngine.canon(out))
        XCTAssertEqual(try b.loadState()?.userId, "u")
        try b.saveState(nil)  // sign-out / sync off: nothing is inherited by a later account
        XCTAssertNil(try FileSyncLocal(folder: dir).loadState())
        XCTAssertNil(try FileSyncLocal(folder: dir).read("applications"))
    }

    func testAnUnreadableFileFailsInsteadOfStartingEmpty() throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: dir.appendingPathComponent(FileSyncLocal.fileName))
        XCTAssertThrowsError(try FileSyncLocal(folder: dir).read("profile"))  // an empty start would push nothing over real data, but would lose it locally
    }

    func testAFileThatCantBeOpenedIsNotEmpty() throws {
        // A locked phone (complete file protection) can't open the file: that must throw, never read as "no data",
        // or a background refresh would clear reminders and see sync as off. A folder in its place can't be read either.
        try FileManager.default.createDirectory(at: dir.appendingPathComponent(FileSyncLocal.fileName), withIntermediateDirectories: true)
        let l = FileSyncLocal(folder: dir)
        XCTAssertThrowsError(try l.loadState())
        XCTAssertThrowsError(try l.read("applications"))
        XCTAssertThrowsError(try Companion(local: l).reminders())
        XCTAssertThrowsError(try l.update("profile") { _ in ["name": "x"] }, "never rebuilt from empty")
    }

    func testPullsWhatTheWebAndTheMacWrote() async throws {
        struct V: Decodable { struct B: Decodable { var kind: String; var version: Int; var keyId: String; var plaintext: String; var blob: String }; var blobs: [B] }
        for name in ["ts_sealed", "swift_sealed"] {
            let v = try JSONDecoder().decode(V.self, from: Fixture.data("sync/\(name).json"))
            let server = FakeSyncServer()
            for b in v.blobs { server.blobs[b.kind] = .init(version: b.version, keyId: b.keyId, ciphertext: Data(base64Encoded: b.blob)!) }
            let keys = MemoryKeys(); keys.keys["user-1"] = SymmetricKey(data: Data(0..<32))
            let local = FileSyncLocal(folder: dir.appendingPathComponent(name))
            try local.saveState(SyncState(userId: "user-1", keyId: v.blobs[0].keyId))
            let r = try await SyncEngine(remote: server, local: local, keys: keys).syncNow()
            XCTAssertGreaterThan(r.pulled, 0, name)
            for b in v.blobs where SyncEngine.synced.contains(where: { $0.kind == b.kind }) {
                XCTAssertEqual(SyncEngine.canon(try FileSyncLocal(folder: dir.appendingPathComponent(name)).read(b.kind)),
                               SyncEngine.canon(try JSONSerialization.jsonObject(with: Data(b.plaintext.utf8))), "\(name) \(b.kind)")
            }
            let c = Companion(local: local)
            if v.blobs.contains(where: { $0.kind == "profile" }) { XCTAssertNotNil(try c.profile(), "\(name) profile decodes for ranking") }
        }
    }
}
