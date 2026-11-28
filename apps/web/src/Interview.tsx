// Interview Prep (v4 P5.1): the Mac InterviewView on libs/core interview.ts. Questions, STAR stories cited from resume
// bullets (Guard-checked), and a mock interviewer whose feedback is Guard-checked too. Saved in IndexedDB ("interviewPrep").
import { useEffect, useState } from "react";
import { PROVIDER_NAME, checkFeedback, fallbackStories, feedbackPrompt, guardStories, interviewQuestions, isObject, storyBullets, storyList, storyPrompt,
  type AIConfig, type InterviewQuestion, type MockFeedback, type ResumeContent, type StarStory } from "@offerlane/core";
import { askJSON, readyAI } from "./ai.js";
import { loadResume } from "./data.js";
import { getItem, setItem } from "./store.js";

type Prep = { stories: StarStory[]; practice: { day: string; question: string; score: number }[] };
type Msg = { ok: boolean; text: string };
const TABS = ["Questions", "STAR Stories", "Mock Interview"] as const;
const KIND = { role: "Role", skill: "Skill", behavioral: "Behavioral" } as const;
/** H1: only a voice that runs on this device reads the question; a browser's network voices send the text to their vendor. */
export function localVoice(): SpeechSynthesisVoice | undefined {
  const vs = typeof speechSynthesis === "undefined" ? [] : speechSynthesis.getVoices().filter((v) => v.localService);
  const lang = navigator.language.slice(0, 2);
  return vs.find((v) => v.lang.startsWith(lang)) ?? vs[0];
}
const canSpeak = typeof speechSynthesis !== "undefined";
const hush = () => { if (canSpeak) speechSynthesis.cancel(); };
const prepOf = (v: unknown): Prep => {
  const o = isObject(v) ? v : {};
  return { stories: Array.isArray(o.stories) ? (o.stories as StarStory[]) : [], practice: Array.isArray(o.practice) ? (o.practice as Prep["practice"]) : [] };
};

export function Interview() {
  const [ready, setReady] = useState(false);
  const [ai, setAI] = useState<AIConfig>();
  const [resume, setResume] = useState<ResumeContent>();
  const [prep, setPrep] = useState<Prep>({ stories: [], practice: [] });
  const [role, setRole] = useState("");
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Questions");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<MockFeedback>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>();

  useEffect(() => {
    Promise.all([readyAI(), loadResume().catch(() => undefined), getItem("interviewPrep").catch(() => undefined)]).then(([c, v, p]) => {
      setAI(c); setResume(v?.content); setPrep(prepOf(p));
      const r = v?.content.experience[0]?.title ?? "";
      setRole(r); load(r); setReady(true);
    });
    return hush;
  }, []);
  // SHORTCUT: no gap report on the web yet (SkillPlanner isn't ported), so there are no "Skill" questions here.
  const load = (r: string) => {
    const qs = interviewQuestions(r);
    setQuestions(qs);
    setQuestion((q) => (qs.some((x) => x.text === q) ? q : qs[0]?.text ?? ""));
  };
  const save = (p: Prep) => {
    setPrep(p);
    setItem("interviewPrep", p).catch(() => setMsg({ ok: false, text: "Couldn't save your interview prep. Free some disk space, then try again." }));
  };

  async function draft() {
    if (!resume) { setMsg({ ok: false, text: "Add a resume on the Resumes screen first, then draft stories." }); return; }
    const src = storyBullets(resume).slice(0, 40);
    if (src.length === 0) { setMsg({ ok: false, text: "Your resume has no bullet points to build stories from. Add one on the Resumes screen." }); return; }
    if (!ai) { save({ ...prep, stories: fallbackStories(src) }); setMsg({ ok: true, text: "No AI is connected, so each story starts from one resume bullet. Fill in the rest, or connect an AI." }); return; }
    setBusy(true); setMsg(undefined);
    try {
      const d = await askJSON(ai, { system: "", prompt: storyPrompt(storyList(src)), smart: true, maxTokens: 1800 }, isObject);
      const all = (d as { stories?: unknown[] }).stories?.length ?? 0, kept = guardStories(d, src);
      if (kept.length === 0) { save({ ...prep, stories: fallbackStories(src) }); setMsg({ ok: true, text: "The AI's stories didn't stick to your resume, so each story starts from one bullet instead." }); }
      else { save({ ...prep, stories: kept }); if (all > kept.length) setMsg({ ok: true, text: `${all - kept.length} AI draft${all - kept.length === 1 ? "" : "s"} left out: they added facts your resume doesn't have.` }); }
    } catch (e) {
      save({ ...prep, stories: fallbackStories(src) });
      setMsg({ ok: false, text: `The AI couldn't draft stories (${e instanceof Error ? e.message : "unknown error"}). Each story starts from one resume bullet instead.` });
    } finally { setBusy(false); }
  }

  async function ask() {
    if (!ai) return;
    setBusy(true); setMsg(undefined);
    try {
      const f = checkFeedback(await askJSON(ai, { system: "", prompt: feedbackPrompt(question, answer, role), smart: false, maxTokens: 600 }, isObject), question, answer, role);
      setFeedback(f);
      save({ ...prep, practice: [...prep.practice, { day: new Date().toISOString().slice(0, 10), question, score: f.score }] });
    } catch (e) { setMsg({ ok: false, text: `Couldn't get feedback: ${e instanceof Error ? e.message : "unknown error"}` }); }
    finally { setBusy(false); }
  }
  const speak = () => {
    if (speechSynthesis.speaking) { hush(); return; }
    const v = localVoice();
    if (!v) { setMsg({ ok: false, text: "This browser has no voice on this device, so the question can't be read aloud here." }); return; }
    const u = new SpeechSynthesisUtterance(question);
    u.voice = v; u.lang = v.lang;
    speechSynthesis.speak(u);
  };
  const next = () => {
    hush();
    const i = questions.findIndex((q) => q.text === question);
    setQuestion(questions.length === 0 ? "" : questions[(i + 1) % questions.length]!.text); setAnswer(""); setFeedback(undefined);
  };
  const editStory = (id: string, k: "situation" | "task" | "action" | "result", v: string) =>
    save({ ...prep, stories: prep.stories.map((s) => (s.id === id ? { ...s, [k]: v } : s)) });

  if (!ready) return <p className="muted">Loading…</p>;
  const bulletText = new Map(resume ? storyBullets(resume).map((b) => [b.id, b.text]) : []);
  const last = prep.practice.at(-1);
  return (
    <div className="hero">
      <p className="muted">Practise for {role === "" ? "your next role" : role}. Stories use only what your resume says.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); load(role); }}>
        <label>Interview role <input type="text" value={role} onChange={(e) => setRole(e.target.value)} /></label>
        <button type="submit" className="secondary">Show questions</button>
      </form>
      <div className="row" role="group" aria-label="Section">
        {TABS.map((t) => <button key={t} type="button" className={t === tab ? undefined : "secondary"} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      <p className="muted">{ai ? `Drafting stories sends your resume bullets, and feedback sends your answer, to ${ai.provider === "managed" ? "the AI behind your Offerlane credits, through Offerlane's server, which keeps none of it" : `${PROVIDER_NAME[ai.provider]}, the AI you connected`}.`
        : "No AI connected: stories start from your bullets and you fill them in. Mock feedback needs an AI (Connect AI in the sidebar)."}</p>
      <p role={msg && !msg.ok ? "alert" : "status"} className={msg ? (msg.ok ? "muted" : "bad") : undefined}>{msg?.text}</p>

      {tab === "Questions" && (
        <section className="card">
          <h2>Common questions</h2>
          <p className="muted">Typical for this kind of role; real interviews vary.</p>
          <ul className="matches">{questions.map((q) => (
            <li key={q.text} className="row"><span className="chip">{KIND[q.kind]}</span><span className="grow">{q.text}</span>
              <button type="button" className="secondary" aria-label={`Practise: ${q.text}`} onClick={() => { setQuestion(q.text); setAnswer(""); setFeedback(undefined); setTab("Mock Interview"); }}>Practise</button></li>
          ))}</ul>
        </section>
      )}

      {tab === "STAR Stories" && (
        <>
          <button type="button" disabled={busy} onClick={() => void draft()}>{busy ? "Drafting…" : prep.stories.length === 0 ? "Draft stories from my resume" : "Redraft stories"}</button>
          {prep.stories.length === 0 && !busy && <p className="muted">No stories yet. Draft STAR stories from your resume, then edit them in your own words.</p>}
          {prep.stories.map((s) => (
            <section key={s.id} className="card hero" aria-label={`Story: ${s.title}`}>
              <h2>{s.title}</h2>
              {(["situation", "task", "action", "result"] as const).map((k) => (
                <label key={k}>{k[0]!.toUpperCase() + k.slice(1)} <textarea rows={2} value={s[k]} onChange={(e) => editStory(s.id, k, e.target.value)} /></label>
              ))}
              <p className="muted">From your resume: {s.bulletIds.map((i) => bulletText.get(i)).filter(Boolean).join(" · ")}</p>
              {s.warnings.map((w) => <p key={w}>⚠ {w}</p>)}
              <button type="button" className="secondary" aria-label={`Delete story ${s.title}`} onClick={() => save({ ...prep, stories: prep.stories.filter((x) => x.id !== s.id) })}>Delete</button>
            </section>
          ))}
        </>
      )}

      {tab === "Mock Interview" && (
        <section className="card hero">
          <h2>Mock interview</h2>
          <p className="muted">Answer in writing, then get feedback. Nothing is sent until you ask.</p>
          <label>Question <select value={question} onChange={(e) => { hush(); setQuestion(e.target.value); setFeedback(undefined); }}>
            {questions.map((q) => <option key={q.text} value={q.text}>{q.text}</option>)}</select></label>
          {canSpeak && <button type="button" className="secondary" disabled={question === ""} onClick={speak}>Read question aloud</button>}
          <label>Your answer <textarea rows={6} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
          <div className="row">
            <button type="button" disabled={busy || !ai || answer.trim() === ""} onClick={() => void ask()}>{busy ? "Thinking…" : "Get feedback"}</button>
            <button type="button" className="secondary" onClick={next}>Next question</button>
            {last && <span className="muted">Last score: {last.score}/5 · {prep.practice.length} practised</span>}
          </div>
          {feedback && (
            <section aria-label="Feedback">
              <p><strong>{feedback.score}/5</strong></p>
              <ul>{feedback.strengths.map((x) => <li key={`s-${x}`}>✓ {x}</li>)}{feedback.improve.map((x) => <li key={`i-${x}`}>↑ {x}</li>)}</ul>
              {feedback.followUp !== "" && <p><em>Follow-up: {feedback.followUp}</em></p>}
            </section>
          )}
        </section>
      )}
    </div>
  );
}
