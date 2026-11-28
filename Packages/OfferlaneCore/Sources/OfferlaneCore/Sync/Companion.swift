import Foundation

/// The iOS companion's decisions (P4.5), on the synced web JSON (`FileSyncLocal`): rank the shared job index on the phone
/// with the synced profile + resume (the web's Discover rules), approve/decline, and spot roles that went quiet.
/// No AI call and no apply on the phone (D4): an approved role is finished on the Mac or the web.
public struct Companion: Sendable {
    public struct Match: Identifiable, Sendable { public var job: Job; public var score: Double; public var why: [String]; public var id: String { job.id }
        public init(job: Job, score: Double, why: [String]) { self.job = job; self.score = score; self.why = why } }
    public struct MoveError: LocalizedError { public let errorDescription: String? }
    /// Below this the phone doesn't announce a match (title + a skill or two is ~50; location and freshness alone are ~20).
    public static let notifyScore = 50.0

    public let local: any SyncLocal
    public init(local: any SyncLocal) { self.local = local }

    /// A job from the shared index (web jobs.ts toJob): shared data, so only http(s) links are kept.
    public static func job(id: String, company: String, title: String, location: String, url: String, applyUrl: String,
                           ats: String, posted: String?, description: String) -> Job {
        let web = { (u: String) in u.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) != nil ? u : "" }
        var j = Job(company: company, title: title, location: location, url: web(url), id: id)
        j.applyUrl = web(applyUrl); j.ats = ats; j.posted = posted; j.description = description; j.source = "index"
        return j
    }

    public func profile() throws -> Profile? { StoreSyncLocal.decode(try local.read("profile")) }
    public func resume() throws -> ResumeVersion? { StoreSyncLocal.decode(try local.read("resumes")) }

    /// Every readable synced role, as a Job (status, local `updated`, score). Unreadable records are skipped.
    public func saved() throws -> [String: Job] {
        var out: [String: Job] = [:]
        for (id, v) in try local.read("applications") as? [String: Any] ?? [:] {
            guard let r = v as? [String: Any], let w = r["job"] as? [String: Any],
                  let status = (r["status"] as? String).flatMap(JobStatus.init(rawValue:)) else { continue }
            var j = Job(company: "", title: "", id: id)
            StoreSyncLocal.takeWire(w, into: &j)
            j.status = status; j.localScore = r["score"] as? Double
            j.updated = StoreSyncLocal.local(r["updated"] as? String ?? ""); j.firstSeen = StoreSyncLocal.local(r["created"] as? String ?? "")
            out[id] = j
        }
        return out
    }

    /// The web's rank(): localScore with the resume's titles/skills and the profile's city, best first; roles already saved are left out.
    public func rank(_ jobs: [Job], now: Date = Date()) throws -> [Match] {
        guard let p = try profile(), let r = try resume() else { return [] }
        var s = SearchConfig(); s.locations = p.personal.city.isEmpty ? [] : [p.personal.city]
        let ctx = Ranking.Context(resume: r.content, profile: p, search: s), visa = Visa(profile: p, sponsorsDir: URL(fileURLWithPath: "/nonexistent"))
        let known = try saved()
        return jobs.filter { known[$0.id] == nil }.map { j0 in
            var j = j0
            let score = Ranking.localScore(&j, ctx: ctx, visa: visa, now: now), d = j.description.lowercased()
            return Match(job: j, score: score, why: Array(ctx.skills.filter { !$0.isEmpty && d.contains($0) }.prefix(4)))
        }.sorted { $0.score > $1.score }
    }

    /// Approve (→ tailoring) or decline, as the web's setStatus: one write, through the StateMachine, other devices' keys kept.
    public func triage(_ m: Match, to status: JobStatus, now: Date = Date()) throws {
        guard status == .tailoring || status == .declined else { throw MoveError(errorDescription: "The phone can only approve or decline a role.") }
        let t = StoreSyncLocal.isoMs.string(from: now)
        var failure: MoveError?
        _ = try local.update("applications") { v in
            var all = v as? [String: Any] ?? [:]
            var rec = all[m.id] as? [String: Any] ?? [:]
            let raw = rec["status"] as? String
            // A status this version doesn't know (a newer client's) is refused, as the web refuses it, never read as "found".
            guard let old = raw.map({ JobStatus(rawValue: $0) }) ?? .found else {
                failure = MoveError(errorDescription: "This role was moved on another device by a newer Offerlane. Update this app to change it."); return v
            }
            guard StateMachine.canMove(old, to: status) else { failure = MoveError(errorDescription: "This role is already \(old.title); it can't move to \(status.title)."); return v }
            rec["job"] = StoreSyncLocal.wireJob(m.job); rec["score"] = m.score; rec["status"] = status.rawValue
            rec["created"] = rec["created"] as? String ?? t; rec["updated"] = t
            all[m.id] = rec
            return all
        }
        if let failure { throw failure }
    }

    /// Applications waiting on the employer for `PipelineHints.staleDays` or more.
    public func stale(now: Date = Date()) throws -> [Job] {
        try saved().values.filter { PipelineHints.isStale($0, now: now) }.sorted { $0.updated < $1.updated }
    }
    /// 10:00 local on the day a waiting role counts as quiet (a reminder scheduled for then fires even with the app closed).
    public static func quietDate(_ j: Job) -> Date {
        let cal = Calendar(identifier: .gregorian)
        let day = Dates.isoSeconds.date(from: j.updated).map { cal.startOfDay(for: $0) } ?? Date()
        return cal.date(byAdding: DateComponents(day: PipelineHints.staleDays, hour: 10), to: day) ?? day
    }

    /// Local reminders to schedule: roles waiting on the employer that go quiet later, soonest first. Roles already quiet are
    /// flagged in Pipeline instead (no burst of notifications), and `limit` stays well under iOS's 64 pending requests.
    public func reminders(now: Date = Date(), limit: Int = 20) throws -> [(job: Job, at: Date)] {
        Array(try saved().values.filter { [.applied, .acknowledged].contains($0.status) }.map { ($0, Self.quietDate($0)) }
            .filter { $0.1 > now }.sorted { $0.1 < $1.1 }.prefix(limit)).map { (job: $0.0, at: $0.1) }
    }

    /// Matches worth a notification: good enough and not announced before.
    public static func newMatches(_ ranked: [Match], seen: Set<String>) -> [Match] {
        ranked.filter { $0.score >= notifyScore && !seen.contains($0.id) }
    }
}
