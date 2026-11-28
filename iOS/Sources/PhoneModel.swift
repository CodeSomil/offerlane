import Foundation
import Observation
import OfferlaneAPI
import OfferlaneCore

/// What the phone talks to: the Offerlane cloud, or (UI tests, DEBUG only) a canned stand-in.
struct Backend {
    var signIn: @MainActor () async throws -> CloudSession
    var remote: (CloudSession) -> any SyncRemote
    var search: (String, CloudSession) async throws -> [Job]
}

/// The iOS companion (v4 P4.5): sign in, unlock with the recovery key, pull/push the encrypted sync blobs, rank the shared
/// job index on the phone, approve/decline, and remind about quiet roles. No AI and no apply here (D4).
@MainActor @Observable
final class PhoneModel {
    enum Phase: Equatable { case signedOut, checking, newAccount, needsKey, otherAccount, ready(last: String?), showKey(String) }
    var phase: Phase = .signedOut
    var busy = false
    var error: String?
    var notice: String?
    var query = ""
    var matches: [Companion.Match] = []
    var saved: [Job] = []

    let local: FileSyncLocal
    let keychain: Keychain
    let backend: Backend
    var companion: Companion { Companion(local: local) }
    static let sessionAccount = "cloud-session"

    init(local: FileSyncLocal, keychain: Keychain, backend: Backend) {
        self.local = local; self.keychain = keychain; self.backend = backend
        reload()
    }

    var session: CloudSession? {
        keychain.get(account: Self.sessionAccount).flatMap { try? JSONDecoder().decode(CloudSession.self, from: Data($0.utf8)) }.flatMap { $0.isValid ? $0 : nil }
    }
    var engine: SyncEngine? { session.map { SyncEngine(remote: backend.remote($0), local: local, keys: keychain) } }

    /// Re-read what's on the phone (after a pull, a triage, a relaunch).
    func reload() {
        saved = ((try? companion.saved()) ?? [:]).values.filter { !$0.status.isHidden }.sorted { $0.updated > $1.updated }
        if query.isEmpty { query = (try? companion.resume())??.content.suggestedTitles.first ?? "" }
        matches = (try? companion.rank(matches.map(\.job))) ?? []
    }

    func check() async {
        guard let e = engine else { phase = .signedOut; return }
        if case .showKey = phase { return }
        await run {
            phase = .checking
            switch try await e.setup() {
            case .ready(let last): phase = .ready(last: last)
            case .newAccount: phase = .newAccount
            case .needsKey: phase = .needsKey
            case .otherAccount: phase = .otherAccount
            }
        }
    }
    private var signInTask: Task<Void, Never>?
    func signIn() async {
        let t = Task {
            await run {
                let s = try await backend.signIn()
                try keychain.set(String(decoding: try JSONEncoder().encode(s), as: UTF8.self), account: Self.sessionAccount)
            }
            await check()
        }
        signInTask = t
        await t.value
        signInTask = nil
    }
    /// The sign-in sheet was closed: stop waiting for its redirect (otherwise Settings stays busy until the 5-minute timeout).
    func cancelSignIn() { signInTask?.cancel() }
    func signOut() {
        keychain.delete(account: Self.sessionAccount)
        phase = .signedOut; error = nil; matches = []
        Task { await Reminders.clear() }
    }
    func create() async {
        guard let e = engine else { return signOut() }
        await run { phase = .showKey(try await e.createKeyring()) }
    }
    func restore(_ key: String) async {
        guard let e = engine else { return signOut() }
        await run { try await e.restoreKeyring(key) }
        await check()
        if case .ready = phase { await syncNow() }
    }
    /// `quiet`: after a triage, whose own notice stays on screen.
    func syncNow(quiet: Bool = false) async {
        guard let e = engine else { return signOut() }
        await run {
            let r = try await e.syncNow()
            if !quiet { notice = r.pulled + r.pushed == 0 ? "Everything is already in sync." : "Synced: \(r.pulled) updated here, \(r.pushed) sent." }
        }
        reload()
        await Reminders.refresh(self)
        await check()
    }
    func turnOff() async {
        guard let e = engine else { return signOut() }
        await run { try e.forget() }
        reload()
        await check()
    }

    /// Search the shared index for `query` and rank it here. Only the title words leave the phone.
    func search() async {
        guard let s = session else { error = "Sign in (Settings) to search Offerlane's job index."; return }
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        UserDefaults.standard.set(q, forKey: Reminders.queryKey)  // the background refresh searches the same title
        await run { matches = try companion.rank(try await backend.search(q, s)) }
        Reminders.markSeen(matches.map(\.id))
    }

    /// Approve or decline, then send it (when sync is on) so the Mac and the web pick it up.
    func triage(_ m: Companion.Match, approve: Bool) async {
        do {
            try companion.triage(m, to: approve ? .tailoring : .declined)
            notice = approve ? "Approved \(m.job.title) at \(m.job.company). Finish it on your Mac or the web." : "Declined \(m.job.title) at \(m.job.company)."
        } catch { self.error = error.plainMessage; return }
        matches.removeAll { $0.id == m.id }
        reload()
        await Reminders.refresh(self)
        if case .ready = phase { await syncNow(quiet: true) }
    }

    private func run(_ f: () async throws -> Void) async {
        busy = true; error = nil
        defer { busy = false }
        do { try await f() } catch {
            self.error = error.plainMessage
            if case .checking = phase { phase = .signedOut }
        }
    }
}

extension Backend {
    /// The real cloud (CloudConfig: dev defaults until hosting).
    static func cloud(_ config: CloudConfig, open: @escaping @MainActor (URL) async -> Void, close: @escaping @MainActor () -> Void) -> Backend {
        Backend(
            signIn: { defer { close() }; return try await CloudSignIn(config: config) { url in await open(url) }.signIn() },
            remote: { s in let t = s.token; return HTTPSyncRemote(http: SyncHTTP(client: .offerlane(serverURL: config.api, token: { t }))) },
            search: { q, s in
                let t = s.token
                let client = Client.offerlane(serverURL: config.api, token: { t })
                let out: Operations.ListJobs.Output
                do { out = try await client.listJobs(query: .init(q: q, limit: 50)) } catch {
                    throw PhoneError("Couldn't reach Offerlane's job index. Check your connection and try again.")
                }
                switch out {
                case .ok(let r):
                    return try r.body.json.items.map {
                        Companion.job(id: $0.id, company: $0.company, title: $0.title, location: $0.location, url: $0.url, applyUrl: $0.applyUrl,
                                      ats: $0.ats.rawValue, posted: $0.postedAt, description: $0.description)
                    }
                case .unauthorized: throw PhoneError("Your sign-in has expired. Sign in again in Settings.")
                case .tooManyRequests: throw PhoneError("Too many searches in a short time. Try again in a minute.")
                default: throw PhoneError("The job index couldn't answer. Try again later.")
                }
            })
    }
}

struct PhoneError: LocalizedError {
    let message: String
    init(_ m: String) { message = m }
    var errorDescription: String? { message }
}
