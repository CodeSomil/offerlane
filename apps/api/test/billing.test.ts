// v4 P5.4: billing. A live Stripe key is refused until LEGAL_APPROVED; only a correctly signed, paid session of one of
// our packs grants credits, exactly once per session; the client never chooses the amount.
import pg from "pg";
import { createHmac } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dbCredits, MODELS, type ManagedAI } from "../src/ai.js";
import { buildApp } from "../src/app.js";
import { dbUsers } from "../src/auth.js";
import { isStripeCheckout, PACK_MICRO, paidPack, stripe, stripeKeyAllowed, verifyStripeSignature, type Billing } from "../src/billing.js";
import { migrate } from "../src/db/migrate.js";
import { dbIdempotency } from "../src/idempotency.js";
import { audience, fakeIssuer, issuer, memorySync, memoryUsers } from "./fakeIssuer.js";
import { adminUrl, freshDatabase } from "./testdb.js";

const iss = await fakeIssuer();
const WHSEC = "whsec_test_secret";
const sign = (body: string, secret = WHSEC, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

test("a live key is refused until the legal review is done; anything else is refused always", () => {
  expect(stripeKeyAllowed("sk_test_abc123", false)).toBe(true);
  expect(stripeKeyAllowed("rk_test_abc123", false)).toBe(true);
  expect(stripeKeyAllowed("sk_live_abc123", false)).toBe(false);
  expect(stripeKeyAllowed("rk_live_abc123", false)).toBe(false);
  expect(stripeKeyAllowed("sk_live_abc123", true)).toBe(true);
  for (const k of ["", "sk_test_", "pk_test_abc", "sk_abc", "sk_test_abc\n"]) expect(stripeKeyAllowed(k, true), k).toBe(false);
});

test("the Stripe signature: right secret, fresh timestamp, any v1 entry", () => {
  const body = '{"id":"evt_1"}', raw = Buffer.from(body);
  expect(verifyStripeSignature(raw, sign(body), WHSEC)).toBe(true);
  expect(verifyStripeSignature(raw, `${sign(body, "whsec_old")},${sign(body).split(",")[1]}`, WHSEC)).toBe(true); // rotation
  expect(verifyStripeSignature(raw, sign(body, "whsec_other"), WHSEC)).toBe(false);
  expect(verifyStripeSignature(Buffer.from(body + " "), sign(body), WHSEC)).toBe(false);
  expect(verifyStripeSignature(raw, sign(body, WHSEC, Math.floor(Date.now() / 1000) - 301), WHSEC)).toBe(false);
  expect(verifyStripeSignature(raw, undefined, WHSEC)).toBe(false);
  expect(verifyStripeSignature(raw, "t=abc,v1=zz", WHSEC)).toBe(false);
  expect(verifyStripeSignature(raw, sign(body).replace("v1=", "v0="), WHSEC)).toBe(false);
});

test("only Stripe's own Checkout host is accepted", () => {
  expect(isStripeCheckout("https://checkout.stripe.com/c/pay/cs_test_1")).toBe(true);
  for (const u of ["https://checkout.stripe.com.evil.example/c/pay/cs_test_1", "https://evil.example/checkout.stripe.com", "http://checkout.stripe.com/c/pay/cs_test_1", "https://checkout.stripe.com:8443/c/pay/cs_test_1", "https://user@checkout.stripe.com/c/pay/cs_test_1", "javascript:alert(1)", "", 7]) expect(isStripeCheckout(u), String(u)).toBe(false);
});

test("checkout sends the pack's price, the user and card only; a Stripe error carries no detail", async () => {
  const sent: { url: string; init: RequestInit }[] = [];
  let status = 200;
  const s = stripe("sk_test_k", "https://app.example/settings", WHSEC, (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(JSON.stringify(status === 200 ? { url: "https://checkout.stripe.com/c/pay/cs_test_1" } : { error: { message: "secret detail" } }), { status });
  }) as typeof fetch);
  expect(await s.checkout("u-1", "usd10")).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
  expect(sent[0]!.url).toBe("https://api.stripe.com/v1/checkout/sessions");
  expect((sent[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer sk_test_k");
  const f = Object.fromEntries(sent[0]!.init.body as URLSearchParams);
  expect(f).toMatchObject({
    mode: "payment", "payment_method_types[0]": "card", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": "1000",
    client_reference_id: "u-1", "metadata[userId]": "u-1", "metadata[pack]": "usd10",
    success_url: "https://app.example/settings?credits=done", cancel_url: "https://app.example/settings?credits=cancelled",
  });
  status = 400;
  const e = await s.checkout("u-1", "usd5").catch((x: Error) => x);
  expect(String(e)).toBe("Error: stripe 400");
});

test("a session buys credits only when paid, ours, and the amount matches the pack", () => {
  const u = "6f1c2b9e-4d1a-4c5b-9a7e-1b2c3d4e5f60";
  const ok = { id: "cs_test_a1", payment_status: "paid", client_reference_id: u, metadata: { userId: u, pack: "usd5" }, amount_total: 500, currency: "usd" };
  expect(paidPack(ok)).toEqual({ userId: u, pack: "usd5", ref: "cs_test_a1" });
  for (const bad of [
    { payment_status: "unpaid" }, { amount_total: 100 }, { currency: "eur" }, { metadata: { userId: u, pack: "usd1000" } },
    { metadata: { userId: "someone-else", pack: "usd5" } }, { client_reference_id: "not-a-uuid", metadata: { userId: "not-a-uuid", pack: "usd5" } },
    { id: "pi_123" }, { id: undefined },
  ]) expect(paidPack({ ...ok, ...bad }), JSON.stringify(bad)).toBeNull();
});

describe.skipIf(!adminUrl)("billing on Postgres", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>, pool: pg.Pool, app: ReturnType<typeof buildApp>;
  let logs = "", fail = false;
  const asked: [string, string][] = [];
  const billing: Billing = { webhookSecret: WHSEC, live: false, checkout: async (userId, pack) => {
    if (fail) throw new Error("stripe 500");
    asked.push([userId, pack]); return "https://checkout.stripe.com/c/pay/cs_test_x";
  } };
  const auth = async (sub: string) => ({ authorization: `Bearer ${await iss.sign({ sub })}` });
  const me = async (sub: string) => (await app.inject({ method: "GET", url: "/v1/me", headers: await auth(sub) })).json().id as string;
  const event = (userId: string, id: string, over: Record<string, unknown> = {}, type = "checkout.session.completed") => JSON.stringify({
    id: `evt_${id}`, type, livemode: false, data: { object: { id, payment_status: "paid", client_reference_id: userId, metadata: { userId, pack: "usd5" }, amount_total: 500, currency: "usd", ...over } },
  });
  const hook = (body: string, sig = sign(body)) =>
    app.inject({ method: "POST", url: "/stripe/webhook", headers: { "content-type": "application/json", "stripe-signature": sig }, payload: body });
  const balance = (u: string) => dbCredits(pool).balance(u);

  beforeAll(async () => {
    db = await freshDatabase();
    await migrate(db.url, "up");
    pool = new pg.Pool({ connectionString: db.url });
    const ai: ManagedAI = { credits: dbCredits(pool), markup: 0, prices: async () => new Map(MODELS.map((m) => [m, { inPerM: 1, outPerM: 1 }])),
      upstream: async () => ({ text: "", promptTokens: 0, completionTokens: 0, costUsd: 0 }) };
    const logStream = new Writable({ write(c, _e, cb) { logs += String(c); cb(); } });
    app = buildApp({ auth: { issuer, audience, jwks: iss.jwks }, users: dbUsers(pool), sync: memorySync(), idempotency: dbIdempotency(pool), ai, billing, logStream });
  });
  afterAll(async () => { await app.close(); await pool.end(); await db.drop(); });

  test("checkout: the signed-in user and a known pack only", async () => {
    const u = await me("buyer");
    const ok = await app.inject({ method: "POST", url: "/v1/billing/checkout", headers: await auth("buyer"), payload: { pack: "usd20" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_x" });
    expect(asked).toEqual([[u, "usd20"]]);
    for (const payload of [{ pack: "usd1" }, { pack: "usd5", amount: 1 }, {}])
      expect((await app.inject({ method: "POST", url: "/v1/billing/checkout", headers: await auth("buyer"), payload })).json()).toEqual({ error: "bad_request" });
    expect((await app.inject({ method: "POST", url: "/v1/billing/checkout", payload: { pack: "usd5" } })).statusCode).toBe(401);
    fail = true;
    const down = await app.inject({ method: "POST", url: "/v1/billing/checkout", headers: await auth("buyer"), payload: { pack: "usd5" } });
    fail = false;
    expect([down.statusCode, down.json()]).toEqual([502, { error: "upstream_failed" }]);
    expect(asked).toHaveLength(1);
  });

  test("a paid session grants its pack once, however often Stripe retries", async () => {
    const u = await me("payer");
    const body = event(u, "cs_test_once");
    for (let i = 0; i < 3; i++) expect((await hook(body)).json()).toEqual({ received: true });
    expect(await balance(u)).toBe(PACK_MICRO.usd5);
    // The async-payment event for the same session is the same purchase.
    await hook(event(u, "cs_test_once", {}, "checkout.session.async_payment_succeeded"));
    expect(await balance(u)).toBe(PACK_MICRO.usd5);
    const rows = await pool.query("SELECT delta, reason, ref FROM credit_ledger WHERE user_id = $1", [u]);
    expect(rows.rows).toEqual([{ delta: String(PACK_MICRO.usd5), reason: "purchase", ref: "cs_test_once" }]);
  });

  test("nothing is granted without a valid signature, a paid session, or a known user", async () => {
    const u = await me("mallory");
    const body = event(u, "cs_test_forged");
    for (const sig of [sign(body, "whsec_guess"), "", sign(body, WHSEC, Math.floor(Date.now() / 1000) - 3600)]) {
      const r = await hook(body, sig);
      expect([r.statusCode, r.json()]).toEqual([400, { error: "bad_signature" }]);
    }
    expect((await app.inject({ method: "POST", url: "/stripe/webhook", headers: { "content-type": "application/json" }, payload: body })).statusCode).toBe(400);
    expect((await hook("not json")).statusCode).toBe(400);
    expect((await hook(event(u, "cs_test_unpaid", { payment_status: "unpaid" }))).statusCode).toBe(200);
    expect((await hook(event(u, "cs_test_cheap", { amount_total: 1 }))).statusCode).toBe(200);
    expect((await hook(event(u, "cs_test_other", {}, "charge.refunded"))).statusCode).toBe(200);
    expect((await hook(event(u, "cs_test_mode").replace('"livemode":false', '"livemode":true'))).statusCode).toBe(200);
    expect(await balance(u)).toBe(0);
    // Paid, then the account was deleted: acknowledged (a retry can't help), nothing to credit.
    const gone = "00000000-0000-4000-8000-000000000000";
    expect((await hook(event(gone, "cs_test_gone"))).statusCode).toBe(200);
    expect((await pool.query("SELECT count(*)::int AS n FROM credit_ledger WHERE ref <> 'cs_test_once'")).rows[0].n).toBe(0);
  });

  test("Stripe's own content type (application/json; charset=utf-8) is accepted", async () => {
    const u = await me("charset"), body = event(u, "cs_test_charset");
    const r = await app.inject({ method: "POST", url: "/stripe/webhook", headers: { "content-type": "application/json; charset=utf-8", "stripe-signature": sign(body) }, payload: body });
    expect([r.statusCode, r.json()]).toEqual([200, { received: true }]);
    expect(await balance(u)).toBe(PACK_MICRO.usd5);
  });

  test("checkout skips idempotency storage: a retry opens another session, nothing is kept", async () => {
    asked.length = 0;
    for (let i = 0; i < 2; i++) {
      const r = await app.inject({ method: "POST", url: "/v1/billing/checkout", headers: { ...(await auth("retry")), "idempotency-key": "k-checkout" }, payload: { pack: "usd5" } });
      expect(r.statusCode).toBe(200);
    }
    expect(asked).toHaveLength(2);
    expect((await pool.query("SELECT 1 FROM idempotency_keys")).rowCount).toBe(0);
  });

  test("the webhook body and the signature never reach the logs", async () => {
    const u = await me("quiet");
    await hook(event(u, "cs_test_logs", { customer_email: "buyer@example.com" }));
    expect(logs).toContain("/stripe/webhook");
    expect(logs).not.toContain("buyer@example.com");
    expect(logs).not.toContain("cs_test_logs");
    expect(logs).not.toContain("v1=");
  });

  test("off: without billing, or without managed AI, both routes say not_enabled", async () => {
    for (const deps of [{ ai: undefined, billing }, { ai: undefined, billing: undefined }]) {
      const off = buildApp({ auth: { issuer, audience, jwks: iss.jwks }, users: memoryUsers(), sync: memorySync(), ...deps });
      const c = await off.inject({ method: "POST", url: "/v1/billing/checkout", headers: await auth("x"), payload: { pack: "usd5" } });
      expect([c.statusCode, c.json()]).toEqual([404, { error: "not_enabled" }]);
      const body = event("6f1c2b9e-4d1a-4c5b-9a7e-1b2c3d4e5f60", "cs_test_off");
      const w = await off.inject({ method: "POST", url: "/stripe/webhook", headers: { "content-type": "application/json", "stripe-signature": sign(body) }, payload: body });
      expect([w.statusCode, w.json()]).toEqual([404, { error: "not_enabled" }]);
      await off.close();
    }
  });
});
