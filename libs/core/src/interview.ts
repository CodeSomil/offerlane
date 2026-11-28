// Port of OfferlaneCore InterviewPrep (v4 P5.1): questions, STAR stories cited from resume bullets, Guard-checked mock feedback.
// Parity: test/interview.test.ts against Fixtures/core/interview_expected.json (Swift InterviewGoldenTests).
import bank from "../../../Packages/OfferlaneCore/Sources/OfferlaneCore/Resources/interview_questions.json" with { type: "json" };
import paths from "../../../Packages/OfferlaneCore/Sources/OfferlaneCore/Resources/career_paths.json" with { type: "json" };
import { heading, sections, type ResumeContent } from "./models.js";
import { guardCheck, noLinks } from "./tailor.js";
import { collapse, norm } from "./text.js";

export type InterviewQuestion = { kind: "behavioral" | "role" | "skill"; text: string };
export type StarStory = { id: string; title: string; situation: string; task: string; action: string; result: string; bulletIds: string[]; warnings: string[] };
export type MockFeedback = { score: number; strengths: string[]; improve: string[]; followUp: string };
export type SourceBullet = { id: string; text: string; heading: string };
/** The part of the Swift GapReport the questions read. */
export type GapLike = { items: { have: boolean; demand: { name: string; kind: string } }[] };

const STOP = new Set(["of", "and", "the", "for", "a", "an", "in", "at", "to"]);
const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w !== "" && !STOP.has(w)));
const TRACKS = paths.tracks as { id: string; ladder: string[] }[];
const BANK = bank as { behavioral: string[]; tracks: Record<string, string[]> };

/** CareerPaths.locate: best rung by shared words over all words (ties: earlier wins); needs half the rung's words. */
export function locateTrack(title: string): string | null {
  const have = words(title);
  let best: [string, number] | null = null;
  for (const t of TRACKS) for (const rung of t.ladder) {
    const want = words(rung), shared = [...want].filter((w) => have.has(w)).length;
    if (want.size === 0 || shared * 2 < want.size) continue;
    const score = shared / new Set([...want, ...have]).size;
    if (score > (best?.[1] ?? 0)) best = [t.id, score];
  }
  return best?.[0] ?? null;
}

export function interviewQuestions(role: string, report?: GapLike | null): InterviewQuestion[] {
  const id = locateTrack(role), track = (id === null ? undefined : BANK.tracks[id]) ?? [];
  const skills = (report?.items ?? []).filter((i) => i.demand.kind !== "cert").slice(0, 4).map((i) =>
    i.have ? `Tell me about your experience with ${i.demand.name}.` : `This role asks for ${i.demand.name}. How would you get up to speed?`);
  return [...track.map((text) => ({ kind: "role" as const, text })), ...skills.map((text) => ({ kind: "skill" as const, text })),
    ...BANK.behavioral.map((text) => ({ kind: "behavioral" as const, text }))];
}

export const storyBullets = (r: ResumeContent): SourceBullet[] =>
  sections(r).flatMap((s) => s.bullets.map((b) => ({ id: b.id, text: b.text, heading: heading(s) }))).filter((b) => b.text !== "");

export const storyList = (src: SourceBullet[]) => src.map((b) => `[${b.id}] ${b.text} (${b.heading})`).join("\n");
export const storyPrompt = (list: string) => `Draft STAR stories for interviews from these resume bullets. Use ONLY facts in the bullets you cite; never add numbers, tools, employers or outcomes.
Return JSON {"stories":[{"title":"short","bullets":["ids you used"],"s":"situation","t":"task","a":"action","r":"result"}]}, at most 6 stories. Leave a field "" if the bullets don't say.
BULLETS:
${list}`;

type Draft = { title?: unknown; bullets?: unknown; s?: unknown; t?: unknown; a?: unknown; r?: unknown };
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** InterviewPrep.guarded: a story survives only if it cites known bullets and every part passes the Guard against them. */
export function guardStories(d: unknown, src: SourceBullet[], id: () => string = () => crypto.randomUUID()): StarStory[] {
  const stories = (d as { stories?: unknown } | null)?.stories;
  if (!Array.isArray(stories)) return [];
  const byId = new Map<string, SourceBullet>();
  for (const b of src) if (!byId.has(b.id)) byId.set(b.id, b);
  const out: StarStory[] = [];
  for (const s of stories as Draft[]) {
    const ids = Array.isArray(s?.bullets) ? s.bullets.filter((x): x is string => typeof x === "string") : [];
    if (ids.length === 0 || ids.length !== (s.bullets as unknown[]).length || !ids.every((i) => byId.has(i))) continue;
    const source = ids.map((i) => byId.get(i)!).map((b) => `${b.text}\n${b.heading}`).join("\n");
    const parts = [s.title, s.s, s.t, s.a, s.r].map((p) => collapse(str(p)));
    const [title, situation, task, action, result] = parts as [string, string, string, string, string];
    const warnings: string[] = [];
    let ok = true;
    for (const p of parts) {
      if (p === "") continue;
      const g = guardCheck(p, source);
      if (!g.ok || !noLinks(p)) { ok = false; break; }
      warnings.push(...g.warnings);
    }
    if (ok) out.push({ id: id(), title: title === "" ? byId.get(ids[0]!)!.heading : title, situation, task, action, result, bulletIds: ids, warnings });
  }
  return out;
}
/** Without an AI (or when every AI story is dropped): one draft per bullet, up to 8. */
export const fallbackStories = (src: SourceBullet[], id: () => string = () => crypto.randomUUID()): StarStory[] =>
  src.slice(0, 8).map((b) => ({ id: id(), title: b.heading, situation: "", task: "", action: b.text, result: "", bulletIds: [b.id], warnings: [] }));

export const feedbackPrompt = (question: string, answer: string, role: string) => `Give interview feedback as a fair, encouraging interviewer for a "${role}" role. Judge structure (STAR), relevance and clarity. Don't invent facts about the candidate.
Return JSON {"score":1-5,"strengths":["..."],"improve":["..."],"followUp":"one follow-up question"}.
QUESTION: ${question}
ANSWER: ${answer}`;

/** InterviewPrep.checked: lines bringing numbers or links the user didn't say are dropped; score clamped to 1...5. */
export function checkFeedback(f: unknown, question: string, answer: string, role: string): MockFeedback {
  const o = (f ?? {}) as Record<string, unknown>;
  const source = `${question}\n${answer}\n${role}`;
  const ok = (s: string) => s !== "" && guardCheck(s, source).ok && noLinks(s);
  const lines = (v: unknown) => (Array.isArray(v) ? v.map((x) => collapse(str(x))).filter(ok).slice(0, 3) : []);
  const score = typeof o.score === "number" && Number.isFinite(o.score) ? Math.trunc(o.score) : 1;
  const follow = collapse(str(o.followUp));
  return { score: Math.min(Math.max(score, 1), 5), strengths: lines(o.strengths), improve: lines(o.improve), followUp: ok(follow) ? follow : "" };
}
