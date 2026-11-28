import { expect, test, type Page } from "@playwright/test";
import { OPENROUTER_BASE, OPENROUTER_PICKS } from "@offerlane/core";
import { API, axeBoth, guards } from "./helpers.js";

// Offerlane credits (P5.5): a third Connect AI choice, shown only when the API answers GET /v1/ai/credits.
guards();

const signIn = (page: Page) => page.addInitScript(() => {
  sessionStorage.setItem("offerlane-session", JSON.stringify({ token: "a.b.c", sub: "u1", expires: Date.now() + 3_600_000 }));
});

/** A stub API: `credits` is the GET /v1/ai/credits answer (status + body). Returns what each route saw. */
async function stubAPI(page: Page, credits: { status: number; json: unknown }) {
  const seen = { credits: 0, chat: [] as any[], checkout: [] as any[], auth: new Set<string>() };
  await page.route(`${API}/v1/**`, (r) => {
    const req = r.request(), u = new URL(req.url()), cors = { "access-control-allow-origin": "*" };
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: { ...cors, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "authorization, content-type" } });
    seen.auth.add(req.headers().authorization ?? "");
    if (u.pathname === "/v1/ai/credits") { seen.credits++; return r.fulfill({ ...credits, headers: cors }); }
    if (u.pathname === "/v1/ai/chat") { seen.chat.push(req.postDataJSON()); return r.fulfill({ headers: cors, json: { text: '{"ok":true}', costMicroUsd: 20, balanceMicroUsd: 4_999_980 } }); }
    if (u.pathname === "/v1/billing/checkout") { seen.checkout.push(req.postDataJSON()); return r.fulfill({ headers: cors, json: { url: "https://checkout.stripe.com/c/pay/cs_test_1" } }); }
    return r.fulfill({ status: 404, headers: cors, json: {} });
  });
  return seen;
}
const ON = { status: 200, json: { balanceMicroUsd: 5_000_000, models: [...new Set(OPENROUTER_PICKS.flatMap((p) => [p.id, p.fast]))] } };

test("signed out: no credits call, no third choice", async ({ page }) => {
  const seen = await stubAPI(page, ON);
  await page.goto("/#/connectAI");
  await expect(page.getByLabel("OpenRouter", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Offerlane credits")).toHaveCount(0);
  expect(seen.credits).toBe(0);  // no sign-in, no call
});

test("server answers 404 not_enabled: no third choice", async ({ page }) => {
  await signIn(page);
  const seen = await stubAPI(page, { status: 404, json: { error: "not_enabled" } });
  await page.goto("/#/connectAI");
  await expect.poll(() => seen.credits).toBe(1);
  await expect(page.getByLabel("Offerlane credits")).toHaveCount(0);
});

test("credits on: balance, curated picks, no key, test call through the API, buy opens Stripe", async ({ page }) => {
  await signIn(page);
  const seen = await stubAPI(page, ON);
  const direct: unknown[] = [];
  await page.route(`${OPENROUTER_BASE}/chat/completions`, (r) => { direct.push(1); return r.fulfill({ status: 500, json: {} }); });
  await page.route("https://checkout.stripe.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Stripe</title><h1>Stripe test checkout</h1>" }));
  await page.goto("/#/connectAI");

  await page.getByLabel("Offerlane credits").check();
  await expect(page.getByText("Balance: $5.00")).toBeVisible();
  await expect(page.getByText(/passes through Offerlane's server to OpenRouter with zero-retention routing/)).toBeVisible();
  await expect(page.getByLabel(/key$/)).toHaveCount(0);  // no key field
  await expect(page.getByText("Other model (developer)")).toHaveCount(0);  // the server takes curated picks only
  await axeBoth(page);

  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByRole("status")).toHaveText(`Connected to Offerlane credits (${OPENROUTER_PICKS[0]!.id}). Kept for this visit only.`);
  expect(seen.chat).toEqual([{ model: OPENROUTER_PICKS[0]!.id, system: "Reply with JSON only.", prompt: 'Reply with {"ok":true}', maxTokens: 20 }]);
  expect(direct).toEqual([]);  // never straight to OpenRouter
  expect([...seen.auth]).toEqual(["Bearer a.b.c"]);
  await expect(page.getByText(`Connected: Offerlane credits · ${OPENROUTER_PICKS[0]!.id}`)).toBeVisible();

  await page.getByRole("button", { name: "Buy $10" }).click();
  await expect(page).toHaveURL("https://checkout.stripe.com/c/pay/cs_test_1");
  expect(seen.checkout).toEqual([{ pack: "usd10" }]);
});

test("back from Stripe: Connect AI opens with the note and a clean address", async ({ page }) => {
  await signIn(page);
  const seen = await stubAPI(page, ON);
  await page.goto("/?credits=done");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connect AI");
  await expect(page.getByText(/Payment received/)).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe("");
  expect(new URL(page.url()).hash).toBe("#/connectAI");
  await expect.poll(() => seen.credits).toBeGreaterThan(0);
  await page.goto("/?credits=cancelled");
  await expect(page.getByText("Payment cancelled. Nothing was charged.")).toBeVisible();
});
