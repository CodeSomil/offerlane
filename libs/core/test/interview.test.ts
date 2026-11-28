// Parity gate (v4 P5.1): libs/core interview.ts must give what Swift InterviewPrep gives (InterviewGoldenTests).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as C from "../src/index.js";

const d = JSON.parse(readFileSync(new URL("../../../Packages/OfferlaneCore/Tests/OfferlaneCoreTests/Fixtures/core/interview_expected.json", import.meta.url), "utf8"));
const content = C.resumeContent(d.inputs.content), report = JSON.parse(d.inputs.report);
const pairs = (qs: C.InterviewQuestion[]) => qs.map((q) => [q.kind, q.text]);

it("questions match Swift, with and without a gap report", () => {
  for (const q of d.questions) {
    expect(pairs(C.interviewQuestions(q.role)), q.role).toEqual(q.plain);
    expect(pairs(C.interviewQuestions(q.role, report)), q.role).toEqual(q.withReport);
  }
});
it("bullets and the story prompt match Swift", () => {
  const src = C.storyBullets(content);
  expect(src.map((b) => [b.id, b.text, b.heading])).toEqual(d.bullets);
  expect(C.storyPrompt(C.storyList(src))).toBe(d.storyPrompt);
});
it("the Guard keeps the same stories as Swift", () => {
  const got = C.guardStories(JSON.parse(d.inputs.drafts), C.storyBullets(content)).map(({ id, ...s }) => s);
  expect(got).toEqual(d.stories);
  expect(C.guardStories({ stories: [{ bullets: ["e1b1", 7], a: "x" }] }, C.storyBullets(content))).toEqual([]);
  expect(C.guardStories("nonsense", C.storyBullets(content))).toEqual([]);
});
it("feedback prompt and checked feedback match Swift", () => {
  const { question: q, answer: a, role: r } = d.inputs;
  expect(C.feedbackPrompt(q, a, r)).toBe(d.feedbackPrompt);
  for (const f of d.feedback) expect(C.checkFeedback(JSON.parse(f.reply), q, a, r)).toEqual(f.out);
  expect(C.checkFeedback(null, q, a, r)).toEqual({ score: 1, strengths: [], improve: [], followUp: "" });
});
it("fallback: one story per bullet, at most 8", () => {
  const src = C.storyBullets(content);
  const f = C.fallbackStories(src), b = src[0]!;
  expect(f.length).toBe(Math.min(8, src.length));
  expect(f[0]).toMatchObject({ title: b.heading, action: b.text, bulletIds: [b.id] });
});
