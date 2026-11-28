import { useEffect, useState } from "react";
import { ANTHROPIC_PICKS, KEY_FORMAT, OPENROUTER_BASE, OPENROUTER_PICKS, PROVIDER_NAME as NAME, parseCatalog, priceText, type AIProvider, type CatalogModel, type Pick } from "@offerlane/core";
import type { Pack } from "@offerlane/contract";
import { ask, checkout, credits, currentAI, readyAI, setCurrentAI } from "./ai.js";
import { forgetAI, rememberAI } from "./store.js";
import { platform } from "./platform.js";

// Where the shells keep a remembered key; the browser build keeps it in IndexedDB.
const shell = platform.name === "web" ? undefined
  : platform.name === "windows" ? { os: "Windows", store: "Windows Credential Manager", here: "on this PC" }
  : { os: "Android", store: "the Android Keystore", here: "on this phone" };

const TIER = { recommended: "Recommended", cheaper: "Cheaper", advanced: "Advanced" } as const;
const KEY_PAGE: Record<Exclude<AIProvider, "managed">, string> = { openrouter: "https://openrouter.ai/keys", anthropic: "https://platform.claude.com/settings/keys" };
const PACKS: readonly [Pack, string][] = [["usd5", "$5"], ["usd10", "$10"], ["usd20", "$20"]];
const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
type Credits = { balanceMicroUsd: number; models: string[] };

/** Back from Stripe Checkout (?credits=done|cancelled): read once, then cleared from the address bar. */
function returned(): string | undefined {
  const v = new URLSearchParams(location.search).get("credits");
  if (v === null) return undefined;
  history.replaceState(null, "", `${location.pathname}#/connectAI`);
  return v === "done" ? "Payment received. Credits appear once Stripe confirms it, usually within a minute." : "Payment cancelled. Nothing was charged.";
}

/** Live OpenRouter prices, read once per visit (D6: never bundled). */
let catalog: Promise<CatalogModel[]> | undefined;
const prices = () => (catalog ??= fetch(`${OPENROUTER_BASE}/models`, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000) })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then(parseCatalog)
  .catch(() => { catalog = undefined; return []; }));  // a failed read is retried on the next visit to this view

export function ConnectAI() {
  const [provider, setProvider] = useState<AIProvider>("openrouter");
  const [pick, setPick] = useState(0);
  const [custom, setCustom] = useState("");
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(false);
  const [models, setModels] = useState<CatalogModel[] | undefined>();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(currentAI);
  // Offerlane credits (P5.5): offered only when the server answers GET /v1/ai/credits, and never in the Android shell (H4).
  const [offer, setOffer] = useState<Credits | undefined>();
  const [back] = useState(returned);
  const managed = provider === "managed";
  const refresh = async () => { if (platform.name !== "android") setOffer(await credits()); };

  useEffect(() => { void readyAI().then((c) => { if (c) setSaved(c); }); }, []);
  useEffect(() => { void refresh(); }, []);
  useEffect(() => { if (provider !== "anthropic") void prices().then(setModels); }, [provider]);

  const picks: readonly Pick[] = managed ? OPENROUTER_PICKS.filter((p) => offer?.models.includes(p.id) && offer.models.includes(p.fast))
    : provider === "openrouter" ? OPENROUTER_PICKS : ANTHROPIC_PICKS;
  const price = (id: string) => (provider === "anthropic" ? "See Anthropic's pricing page" : !models ? "Reading live price…" : priceText(models.find((m) => m.id === id) ?? { id, inPerM: null, outPerM: null }));

  async function buy(pack: Pack) {
    setBusy(true); setStatus(undefined);
    try {
      const url = await checkout(pack);
      // The browser goes to Stripe in this tab, so the sign-in (this tab's sessionStorage) is still there on return; a shell opens the default browser.
      if (platform.name === "web") location.assign(url); else window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) { setStatus({ ok: false, text: err instanceof Error ? err.message : "Couldn't start the payment." }); }
    setBusy(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const k = managed ? "" : key.trim();
    if (!KEY_FORMAT[provider].test(k)) { setStatus({ ok: false, text: `That doesn't look like an ${NAME[provider]} key.` }); return; }
    const p = picks[pick];
    if (!p) { setStatus({ ok: false, text: "No model is available for Offerlane credits right now." }); return; }
    const other = managed ? "" : custom.trim(), smart = other || p.id;
    const c = { provider, key: k, smart, fast: other || p.fast };
    setBusy(true); setStatus(undefined);
    try {
      await ask(c, { system: "Reply with JSON only.", prompt: 'Reply with {"ok":true}', maxTokens: 20, smart: true });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : "The test call failed." });
      setBusy(false); return;
    }
    setCurrentAI(c); setSaved(c); setKey("");
    // Storage is separate from the test call: the key works for this visit even when this browser blocks IndexedDB.
    let note = " Kept for this visit only.";
    try { if (remember) { await rememberAI(c); note = " Remembered on this device."; } else await forgetAI(); }
    catch { note = remember ? ` ${shell ? shell.os : "This browser"} wouldn't store it, so it's kept for this visit only.` : ` Kept for this visit, but a key remembered earlier couldn't be cleared from ${shell ? shell.store : "this browser"}.`; }
    setStatus({ ok: true, text: `Connected to ${NAME[provider]} (${smart}).${note}` });
    if (managed) void refresh();  // the test call was paid from the balance
    setBusy(false);
  }

  async function forget() {
    setCurrentAI(undefined); setSaved(undefined);
    try { await forgetAI(); setStatus({ ok: true, text: "Key forgotten." }); }
    catch { setStatus({ ok: false, text: `Forgotten for this visit, but ${shell ? shell.store : "this browser's storage"} couldn't be cleared.` }); }
  }

  return (
    <form className="stack" onSubmit={save}>
      {managed
        ? <p className="muted">With Offerlane credits, the text of each AI request (such as your resume and a job posting) passes through Offerlane's server to OpenRouter with zero-retention routing. The server doesn't store or log it; it records only what each call cost.</p>
        : <p className="muted">Your key stays {shell ? shell.here : "in this browser"}. Offerlane calls the AI service directly; our servers never see your key or your resume.</p>}
      {back && <p className="card">{back}</p>}
      {saved && <p className="card">Connected: {NAME[saved.provider]} · {saved.smart} <button type="button" onClick={forget}>{saved.provider === "managed" ? "Disconnect" : "Forget key"}</button></p>}
      <fieldset>
        <legend>Service</legend>
        {(offer ? (["openrouter", "anthropic", "managed"] as const) : (["openrouter", "anthropic"] as const)).map((p) => (
          <label key={p} className="radio"><input type="radio" name="provider" checked={provider === p} onChange={() => { setProvider(p); setPick(0); setCustom(""); }} /> {NAME[p]}</label>
        ))}
      </fieldset>
      <fieldset className="cards">
        <legend>Model</legend>
        {picks.map((p, i) => (
          <label key={p.tier} className={i === pick ? "card pick on" : "card pick"}>
            <input type="radio" name="pick" checked={i === pick} onChange={() => setPick(i)} />
            <strong>{TIER[p.tier]}</strong> <code>{p.id}</code>
            <span className="muted">{p.use}</span>
            <span className="muted">{price(p.id)}</span>
            <span className="muted">{p.privacy}</span>
          </label>
        ))}
      </fieldset>
      {managed && offer ? (
        <section className="card stack" aria-label="Offerlane credits">
          <p>Balance: <strong>{dollars(offer.balanceMicroUsd)}</strong> <button type="button" onClick={() => void refresh()}>Refresh balance</button></p>
          {/* SHORTCUT: no credit terms are linked yet; the legal text (terms, refunds) is a human blocker before anyone is charged (P5 gate). */}
          <p className="muted">Each call is paid from this balance at the model's live price. Payment is by card through Stripe.</p>
          <div className="row">{PACKS.map(([p, label]) => <button key={p} type="button" disabled={busy} onClick={() => void buy(p)}>Buy {label}</button>)}</div>
        </section>
      ) : (<>
        <details>
          <summary>Other model (developer)</summary>
          <label>Model id <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={picks[pick]?.id} spellCheck={false} /></label>
        </details>
        <label>{NAME[provider]} key <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} required /></label>
        <p className="muted"><a href={KEY_PAGE[provider as Exclude<AIProvider, "managed">]} target="_blank" rel="noreferrer noopener">Get a key (opens in a new tab)</a></p>
      </>)}
      <label className="radio"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device ({managed ? "only the choice; there is no key" : shell ? `stored in ${shell.store}` : "stored encrypted in this browser"})</label>
      <button type="submit" disabled={busy}>{busy ? "Testing…" : "Test and save"}</button>
      <p role={status && !status.ok ? "alert" : "status"} className={status ? (status.ok ? "ok" : "bad") : undefined}>{status?.text}</p>
    </form>
  );
}
