import XCTest
@testable import OfferlaneCore

final class CompanionTests: XCTestCase {
    let now = ISO8601DateFormatter().date(from: "2026-11-16T12:00:00Z")!
    var local: MemoryLocal!, c: Companion!
    override func setUp() {
        local = MemoryLocal()
        var content = ResumeContent(); content.suggestedTitles = ["Product Designer"]; content.topSkills = ["Figma", "Research"]
        var p = Profile(); p.personal.city = "London"
        local.values["profile"] = StoreSyncLocal.json(p)  // the synced shape, as the Mac and the web write it
        local.values["resumes"] = StoreSyncLocal.json(ResumeVersion(name: "main", label: "Main", isDefault: true, content: content, sourceText: "", sourceFile: ""))
        c = Companion(local: local)
    }
    func job(_ id: String, _ title: String, _ desc: String = "") -> Job {
        Companion.job(id: id, company: "Acme", title: title, location: "London", url: "https://acme.test/\(id)", applyUrl: "javascript:alert(1)",
                      ats: "greenhouse", posted: "2026-11-15", description: desc)
    }

    func testOnlyWebLinksSurviveFromTheSharedIndex() {
        let j = job("a", "Designer")
        XCTAssertEqual(j.url, "https://acme.test/a"); XCTAssertEqual(j.applyUrl, "")
    }

    func testRanksOnDeviceAndHidesRolesAlreadyActedOn() throws {
        let ranked = try c.rank([job("a", "Accountant"), job("b", "Product Designer", "figma and research daily"), job("c", "Product Designer")], now: now)
        XCTAssertEqual(ranked.map(\.job.id), ["b", "c", "a"])
        XCTAssertEqual(ranked[0].why, ["figma", "research"])
        try c.triage(ranked[0], to: .declined, now: now)
        XCTAssertEqual(try c.rank([job("b", "Product Designer")], now: now).count, 0)
    }

    func testTriageWritesTheWebRecordAndFollowsTheStateMachine() throws {
        local.values["applications"] = ["x": ["job": ["id": "x"], "status": "applied", "plan": ["keep": 1], "created": "2026-10-01T00:00:00.000Z"]]
        let m = try c.rank([job("a", "Product Designer")], now: now)[0]
        try c.triage(m, to: .tailoring, now: now)
        let rec = (local.values["applications"] as? [String: Any])?["a"] as? [String: Any]
        XCTAssertEqual(rec?["status"] as? String, "tailoring")
        XCTAssertEqual(rec?["updated"] as? String, "2026-11-16T12:00:00.000Z")
        XCTAssertEqual((rec?["job"] as? [String: Any])?["title"] as? String, "Product Designer")
        XCTAssertThrowsError(try c.triage(m, to: .applied, now: now))  // only approve or decline from the phone
        XCTAssertThrowsError(try c.triage(.init(job: job("x", "T"), score: 0, why: []), to: .declined, now: now))  // applied can't be declined
        XCTAssertNotNil(((local.values["applications"] as? [String: Any])?["x"] as? [String: Any])?["plan"], "other devices' keys are kept")
        var all = local.values["applications"] as! [String: Any]; all["n"] = ["job": ["id": "n"], "status": "on_hold"]; local.values["applications"] = all
        XCTAssertThrowsError(try c.triage(.init(job: job("n", "T"), score: 0, why: []), to: .declined, now: now), "an unknown status is not \"found\"")
    }

    func testStaleRolesAndWhenTheyGoQuiet() throws {
        local.values["applications"] = [
            "old": ["job": ["id": "old", "company": "A", "title": "T"], "status": "applied", "score": 50, "created": "", "updated": "2026-10-20T09:00:00.000Z"],
            "new": ["job": ["id": "new", "company": "B", "title": "T"], "status": "applied", "score": 50, "created": "", "updated": "2026-11-10T09:00:00.000Z"],
            "bad": ["job": "broken", "status": "applied"],
        ]
        let saved = try c.saved()
        XCTAssertEqual(Set(saved.keys), ["old", "new"], "unreadable records are skipped, never a crash")
        XCTAssertEqual(try c.stale(now: now).map(\.id), ["old"])
        let quiet = Companion.quietDate(saved["new"]!)
        XCTAssertEqual(Dates.today(quiet), "2026-11-24")
    }

    func testRemindersAreFutureQuietDatesSoonestFirst() throws {
        func rec(_ status: String, _ updated: String) -> [String: Any] { ["job": ["id": "x"], "status": status, "updated": updated] }
        local.values["applications"] = ["late": rec("applied", "2026-11-14T09:00:00.000Z"), "soon": rec("acknowledged", "2026-11-05T09:00:00.000Z"),
                                        "past": rec("applied", "2026-10-01T09:00:00.000Z"), "draft": rec("tailoring", "2026-11-14T09:00:00.000Z")]
        let r = try c.reminders(now: now)
        XCTAssertEqual(r.map(\.job.id), ["soon", "late"], "already quiet or not waiting on the employer: no reminder")
        XCTAssertEqual(try c.reminders(now: now, limit: 1).map(\.job.id), ["soon"])
    }

    func testNewMatchesAreUnseenAndGoodEnough() throws {
        let ranked = try c.rank([job("a", "Accountant"), job("b", "Product Designer", "figma")], now: now)
        XCTAssertEqual(Companion.newMatches(ranked, seen: []).map(\.job.id), ["b"])
        XCTAssertEqual(Companion.newMatches(ranked, seen: ["b"]).count, 0)
    }
}
