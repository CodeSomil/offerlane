import XCTest
@testable import OfferlaneCore

/// The shared golden for libs/core/src/interview.ts (v4 P5.1): questions, resume bullets, the story and feedback prompts,
/// and what the Guard keeps of sample AI replies. Story ids are random, so they are left out.
/// Regenerate with `OFFERLANE_WRITE_GOLDEN=1 swift test --filter InterviewGoldenTests`.
final class InterviewGoldenTests: XCTestCase {
    static let report = """
    {"role":"Data Scientist","postings":3,"readiness":50,"items":[
     {"demand":{"id":"python","name":"Python","kind":"skill","weight":3,"count":3,"jobIds":["a","b","c"]},"have":true,"share":1,"score":3},
     {"demand":{"id":"aws-ml","name":"AWS ML Specialty","kind":"cert","weight":2,"count":2,"jobIds":["a","b"]},"have":false,"share":0.66,"score":1.3},
     {"demand":{"id":"spark","name":"Spark","kind":"skill","weight":2,"count":2,"jobIds":["a","b"]},"have":false,"share":0.66,"score":1.3},
     {"demand":{"id":"sql","name":"SQL","kind":"skill","weight":2,"count":1,"jobIds":["a"]},"have":true,"share":0.33,"score":0.6},
     {"demand":{"id":"dbt","name":"dbt","kind":"tool","weight":1,"count":1,"jobIds":["a"]},"have":true,"share":0.33,"score":0.3},
     {"demand":{"id":"go","name":"Go","kind":"skill","weight":1,"count":1,"jobIds":["c"]},"have":false,"share":0.33,"score":0.3}]}
    """
    static let drafts = """
    {"stories":[
     {"title":"Forecasting at scale","bullets":["e1b1"],"s":"Products needed a  forecast.","t":"Cut error.","a":"Built a demand forecasting system covering 1,200 products.","r":"Error fell by 30%."},
     {"title":"Unknown source","bullets":["zz9"],"a":"Did things."},
     {"title":"Inflated","bullets":["e1b2"],"a":"Led a team of 4 analysts.","r":"Revenue grew 40%."},
     {"title":"No citation","bullets":[],"a":"Ran reviews."},
     {"bullets":["e1b3"],"a":"Ran weekly reviews with category managers."},
     {"title":"New tool","bullets":["e2b1","e2b2"],"a":"Automated 12 weekly reports with dbt, Airflow and Kubernetes."},
     {"title":"Linked","bullets":["p1b1"],"a":"Published a Prophet wrapper, see https://github.example/x."},
     {"title":"Missing fields","bullets":["p1b1"]}]}
    """
    static let replies = [
        #"{"score":9,"strengths":["Clear   structure.","You grew sales 25%.","Good link to the role.","Concise.","Extra."],"improve":["Add a result.","See www.star.example."],"followUp":"What did you learn?"}"#,
        #"{"score":0,"strengths":[],"improve":["",  "Mention the 4 analysts you led."],"followUp":"How did you save $3M?"}"#,
    ]

    func testInterviewMatchesGolden() throws {
        let v = CoreGoldenTests().version("main", label: "Main")
        let report = try JSONDecoder().decode(GapReport.self, from: Data(Self.report.utf8))
        let roles = ["Senior Data Scientist", "Data Analyst", "Underwater basket weaver", ""]
        let src = InterviewPrep.bullets(v.content)
        let drafts = try JSONDecoder().decode(InterviewPrep.Drafts.self, from: Data(Self.drafts.utf8))
        let stories = InterviewPrep.guarded(drafts, src).map { s -> [String: Any] in
            ["title": s.title, "situation": s.situation, "task": s.task, "action": s.action, "result": s.result, "bulletIds": s.bulletIds, "warnings": s.warnings]
        }
        let (q, a, role) = ("Tell me about a time you led a team.", "I led a team of 4 analysts on pricing experiments.", "Data Scientist")
        let feedback = try Self.replies.map { r -> [String: Any] in
            let f = InterviewPrep.checked(try JSONDecoder().decode(MockFeedback.self, from: Data(r.utf8)), question: q, answer: a, role: role)
            return ["reply": r, "out": ["score": f.score, "strengths": f.strengths, "improve": f.improve, "followUp": f.followUp] as [String: Any]]
        }
        let out: [String: Any] = [
            "inputs": ["content": try json(v.content), "report": Self.report, "drafts": Self.drafts, "question": q, "answer": a, "role": role] as [String: Any],
            "questions": roles.map { r -> [String: Any] in
                ["role": r, "plain": InterviewPrep.questions(role: r, report: nil).map { [$0.kind, $0.text] },
                 "withReport": InterviewPrep.questions(role: r, report: report).map { [$0.kind, $0.text] }]
            },
            "bullets": src.map { [$0.id, $0.text, $0.heading] },
            "storyPrompt": InterviewPrep.storyPrompt(InterviewPrep.storyList(src)),
            "stories": stories,
            "feedbackPrompt": InterviewPrep.feedbackPrompt(question: q, answer: a, role: role),
            "feedback": feedback,
        ]
        let data = try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
        let got = String(decoding: data, as: UTF8.self) + "\n"
        if ProcessInfo.processInfo.environment["OFFERLANE_WRITE_GOLDEN"] == "1" {
            let dst = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Fixtures/core/interview_expected.json")
            try got.write(to: dst, atomically: true, encoding: .utf8)
            return
        }
        XCTAssertEqual(got, String(decoding: Fixture.data("core/interview_expected.json"), as: UTF8.self))
    }

    private func json<T: Encodable>(_ v: T) throws -> Any { try CoreGoldenTests().json(v) }
}
