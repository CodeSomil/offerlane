import "fake-indexeddb/auto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Offerlane credits (P5.5): the managed branch of ask(), credits() and checkout() against a stubbed API.
type Call = { url: string; method: string; auth: string | null; body: unknown };
const calls: Call[] = [];
let answer: (url: string) => Response = () => new Response("{}", { status: 500 });
let store: Record<string, string> = {};
let ai: typeof import("../src/ai.js");

beforeAll(async () => {
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
  vi.stubGlobal("fetch", async (r: Request) => {
    calls.push({ url: r.url, method: r.method, auth: r.headers.get("authorization"), body: r.method === "POST" ? await r.json() : undefined });
    return answer(r.url);
  });
  ai = await import("../src/ai.js");  // the API client keeps the fetch it saw at import
});
beforeEach(() => {
  calls.length = 0;
  store = { "offerlane-session": JSON.stringify({ token: "a.b.c", sub: "u1", expires: Date.now() + 3_600_000 }) };
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const managed = { provider: "managed" as const, key: "", smart: "smart/model", fast: "fast/model" };

describe("Offerlane credits", () => {
  it("ask() posts to /v1/ai/chat with the sign-in token and the right model, never to a provider", async () => {
    answer = () => json(200, { text: '{"ok":true}', costMicroUsd: 12, balanceMicroUsd: 4_999_988 });
    expect(await ai.ask(managed, { system: "S", prompt: "P", maxTokens: 20, smart: false })).toBe('{"ok":true}');
    expect(calls).toEqual([{ url: "http://localhost:8787/v1/ai/chat", method: "POST", auth: "Bearer a.b.c", body: { model: "fast/model", system: "S", prompt: "P", maxTokens: 20 } }]);
  });

  it.each([[401, /sign-in has expired/], [402, /out of Offerlane credits/], [404, /aren't offered/], [429, /Too many/], [502, /Nothing was charged/], [500, /answered 500/]])(
    "ask() turns %i into plain words", async (status, text) => {
      answer = () => json(status, { error: "x" });
      await expect(ai.ask(managed, { system: "", prompt: "P", maxTokens: 20, smart: true })).rejects.toThrow(text);
    });

  it("credits() is undefined when signed out (no call), off (404) or unreachable; the balance when on", async () => {
    store = {};
    expect(await ai.credits()).toBeUndefined();
    expect(calls).toEqual([]);
    store = { "offerlane-session": JSON.stringify({ token: "a.b.c", sub: "u1", expires: Date.now() + 3_600_000 }) };
    answer = () => json(404, { error: "not_enabled" });
    expect(await ai.credits()).toBeUndefined();
    answer = () => { throw new TypeError("offline"); };
    expect(await ai.credits()).toBeUndefined();
    answer = () => json(200, { balanceMicroUsd: 5_000_000, models: ["a"] });
    expect(await ai.credits()).toEqual({ balanceMicroUsd: 5_000_000, models: ["a"] });
    expect(calls.at(-1)!.auth).toBe("Bearer a.b.c");
  });

  it("checkout() sends only the pack and returns Stripe's https URL; anything else is refused", async () => {
    answer = () => json(200, { url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    expect(await ai.checkout("usd10")).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    expect(calls.at(-1)).toMatchObject({ url: "http://localhost:8787/v1/billing/checkout", body: { pack: "usd10" } });
    for (const url of ["javascript:alert(1)", "https://checkout.stripe.com.evil.example/c/pay/cs_test_1", "https://evil.example/checkout.stripe.com", "http://checkout.stripe.com/c/pay/cs_test_1", "https://checkout.stripe.com:8443/c/pay/cs_test_1"]) {
      answer = () => json(200, { url });
      await expect(ai.checkout("usd5"), url).rejects.toThrow(/failed/);
    }
    answer = () => json(404, { error: "not_enabled" });
    await expect(ai.checkout("usd5")).rejects.toThrow(/aren't offered/);
  });
});
