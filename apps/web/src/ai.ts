// The AI config for this visit. It lives in memory unless the user chose "Remember on this device" (store.ts encrypts it).
import { chatRequest, parseJSON, replyText, type AIConfig, type Ask } from "@offerlane/core";
import { apiClient } from "@offerlane/contract/client";
import type { Pack } from "@offerlane/contract";
import { bearer } from "./auth.js";
import { loadAI } from "./store.js";

declare const __API_ORIGIN__: string;
const api = apiClient(__API_ORIGIN__, { credentials: "omit", referrerPolicy: "no-referrer" });
const auth = (): Record<string, string> => { const t = bearer(); return t ? { authorization: `Bearer ${t}` } : {}; };

let current: AIConfig | undefined;
export const currentAI = () => current;
export const setCurrentAI = (c: AIConfig | undefined) => { current = c; };
/** The remembered config, read once; storage failures just mean nothing is remembered. */
let loaded: Promise<void> | undefined;
export const readyAI = async () => { await (loaded ??= loadAI().catch(() => undefined).then((c) => { if (c && !current) current = c; })); return current; };

/** Managed AI credits (P5.5, H2): plain-words errors for the API's answers. */
export const CREDIT_ERROR: Record<number, string> = {
  401: "Your sign-in has expired. Sign in again (Settings) to use Offerlane credits.",
  402: "You're out of Offerlane credits. Buy more in Connect AI.",
  404: "Offerlane credits aren't offered on this server. Choose another AI in Connect AI.",
  429: "Too many requests in a short time. Try again in a minute.",
  502: "The AI service behind Offerlane credits failed. Nothing was charged; try again.",
};
const creditError = (status: number) => new Error(CREDIT_ERROR[status] ?? `Offerlane's server answered ${status}. Try again later.`);
const OFFLINE = "Couldn't reach Offerlane's server. Check your connection and try again.";

/** The balance and models, or undefined when signed out, off on this server (404), or unreachable: then the option isn't shown. */
export async function credits(): Promise<{ balanceMicroUsd: number; models: string[] } | undefined> {
  const headers = auth();
  if (!headers.authorization) return undefined;
  try { return (await api.GET("/v1/ai/credits", { headers, signal: AbortSignal.timeout(10_000) })).data; } catch { return undefined; }
}

/** Only Stripe's own Checkout page is opened, whatever the server sends (apps/api billing.ts isStripeCheckout). */
const isStripeCheckout = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && x.host === "checkout.stripe.com" && !x.username && !x.password; } catch { return false; } };

/** Opens a Stripe Checkout session for a pack and returns its URL. */
export async function checkout(pack: Pack): Promise<string> {
  let r;
  try { r = await api.POST("/v1/billing/checkout", { body: { pack }, headers: auth(), signal: AbortSignal.timeout(20_000) }); } catch { throw new Error(OFFLINE); }
  if (!r.data || !isStripeCheckout(r.data.url)) throw creditError(r.response.status === 200 ? 502 : r.response.status);
  return r.data.url;
}

export async function ask(c: AIConfig, a: Ask): Promise<string> {
  if (c.provider === "managed") {
    let r;
    try {
      r = await api.POST("/v1/ai/chat", { body: { model: a.smart ? c.smart : c.fast, system: a.system, prompt: a.prompt, maxTokens: a.maxTokens },
        headers: auth(), signal: AbortSignal.timeout(120_000) });
    } catch { throw new Error(OFFLINE); }
    if (!r.data) throw creditError(r.response.status);
    return r.data.text;
  }
  const { url, init } = chatRequest(c, a);  // throws for :free OpenRouter models (D6)
  const r = await fetch(url, { ...init, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "The key was refused. Check it and try again." : `The AI service answered ${r.status}.`);
  return replyText(c.provider, await r.json());
}

/** AI.json: on a reply that isn't the JSON asked for, ask once more on the fast model with only the broken reply. */
export const REPAIR_PROMPT = "Fix this into valid JSON. Keep every value; drop any prose or code fences. Reply with the JSON only.\n\n";
export async function askJSON(c: AIConfig, a: Ask, accept: (v: unknown) => boolean): Promise<unknown> {
  const first = await ask(c, a);
  try { return parseJSON(first, accept); } catch { /* one repair retry */ }
  const second = await ask(c, { system: a.system, prompt: REPAIR_PROMPT + first.slice(0, 24_000), smart: false,
    maxTokens: Math.min(a.maxTokens, Math.max(400, Math.floor(first.length / 3) + 200)) });
  return parseJSON(second, accept);
}
