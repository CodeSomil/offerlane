import Foundation

/// The iOS companion's data: the web's sync JSON kept as is (like the web's IndexedDB), in one file the OS encrypts while
/// the phone is locked (`.completeFileProtection`; ignored on macOS, where tests run). No Mac Store: folders and the apply
/// queue don't exist on a phone.
public final class FileSyncLocal: SyncLocal, @unchecked Sendable {  // every access holds `lock`
    public static let fileName = "sync.json"
    struct Disk: Codable { var kinds: [String: String] = [:]; var state: SyncState?; var backups: [String: String] = [:] }
    let url: URL
    let lock = NSLock()
    public init(folder: URL) { url = folder.appendingPathComponent(Self.fileName) }

    func load() throws -> Disk {
        // Only a missing file is empty. Anything else (the phone locked under complete file protection, bad JSON) throws:
        // read as empty, a background run would clear reminders, see sync as off, or rebuild the file from nothing.
        guard FileManager.default.fileExists(atPath: url.path) else { return Disk() }
        return try JSONDecoder().decode(Disk.self, from: try Data(contentsOf: url))
    }
    func save(_ d: Disk) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(d).write(to: url, options: [.atomic, .completeFileProtection])
    }
    func edit<T>(_ f: (inout Disk) throws -> T) throws -> T {
        try lock.withLock { var d = try load(); let r = try f(&d); try save(d); return r }
    }
    static func parse(_ s: String?) -> Any? { s.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8), options: .fragmentsAllowed) } }

    public func read(_ kind: String) throws -> Any? { try lock.withLock { Self.parse(try load().kinds[kind]) } }
    public func update(_ kind: String, _ change: (Any?) -> Any?) throws -> Any? {
        try edit { d in
            let next = change(Self.parse(d.kinds[kind]))
            d.kinds[kind] = next.map { SyncEngine.canon($0) }
            return Self.parse(d.kinds[kind])
        }
    }
    public func backup(_ kind: String, _ value: Any, saved: String) throws {
        // SHORTCUT: as on the web and the Mac, the last backup per kind is kept with no restore UI.
        try edit { $0.backups[kind] = SyncEngine.canon(value) }
    }
    public func loadState() throws -> SyncState? { try lock.withLock { try load().state } }
    public func saveState(_ state: SyncState?) throws {
        try edit { d in if let state { d.state = state } else { d = Disk() } }  // off / sign-out: a later account inherits nothing
    }
}
