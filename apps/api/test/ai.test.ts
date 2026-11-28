// v4 P5.3: managed AI credits. The text must never reach logs or Postgres; picks and privacy flags match libs/core (D6);
// a user can't spend the same balance twice; the ledger can't be rewritten.
import { OPENROUTER_PICKS, OPENROUTER_PRIVACY } from "@offerlane/core";
import pg from "pg";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { chargeFor, dbCredits, holdFor, MODELS, openRouter, PRIVACY, type ManagedAI } from "../src/ai.js";
import { buildApp } from "../src/app.js";
import { dbUsers } from "../src/auth.js";
import { migrate } from "../src/db/migrate.js";
import { dbIdempotency } from "../src/idempotency.js";
import { audience, fakeIssuer, issuer, memorySync } from "./fakeIssuer.js";
import { adminUrl, freshDatabase } from "./testdb.js";

const iss = await fakeIssuer();
const SECRET = "Built demand forecasting for 1,200 products at Acme";

test("only the curated picks, never :free, with the same privacy flags as the apps", () => {
  expect(new Set(MODELS)).toEqual(new Set(OPENROUTER_PICKS.flatMap((p) => [p.id, p.fast]).filter((m) => !m.endsWith(":free"))));
  expect(MODELS.length).toBeGreaterThan(0);
  expect(PRIVACY).toEqual(OPENROUTER_PRIVACY);
});

test("hold is the worst case; the charge uses OpenRouter's cost when given", () => {
  const p = { inPerM: 3, outPerM: 15 };
  expect(holdFor(p, 300, 100, 0)).toBe(100 * 3 + 100 * 15);
  expect(holdFor(p, 300, 100, 0.1)).toBe(Math.ceil(1800 * 1.1));
  expect(chargeFor(p, { text: "", promptTokens: 50, completionTokens: 10, costUsd: null }, 0)).toBe(50 * 3 + 10 * 15);
  expect(chargeFor(p, { text: "", promptTokens: 50, completionTokens: 10, costUsd: 0.0004 }, 0.5)).toBe(600);
});

test("the upstream call sends zero-retention routing and the server key, and errors carry no upstream text", async () => {
  const sent: { url: string; init?: RequestInit }[] = [];
  const reply = (status: number, j: unknown) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
  const or = openRouter("sk-or-server", (async (url: string, init?: RequestInit) => {
    sent.push({ url, ...(init ? { init } : {}) });
    if (url.endsWith("/models")) return reply(200, { data: [{ id: MODELS[0], pricing: { prompt: "0.000003", completion: "0.000015" } }, { id: "x/free:free", pricing: { prompt: "0", completion: "0" } }] });
    if (sent.length > 2) return reply(500, { error: { message: `echo: ${SECRET}` } });
    return reply(200, { choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 7, completion_tokens: 2, cost: 0.00001 } });
  }) as typeof fetch);
  expect([...(await or.prices())]).toEqual([[MODELS[0], { inPerM: 3, outPerM: 15 }]]);
  expect(await or.upstream(MODELS[0]!, "sys", SECRET, 50)).toEqual({ text: "ok", promptTokens: 7, completionTokens: 2, costUsd: 0.00001 });
  const b = JSON.parse(String(sent[1]!.init!.body));
  expect(b.provider).toEqual(OPENROUTER_PRIVACY);
  expect(b.max_tokens).toBe(50);
  for (const s of sent) expect(s.init?.signal, s.url).toBeInstanceOf(AbortSignal);  // both calls are time-bounded
  expect((sent[1]!.init!.headers as Record<string, string>).authorization).toBe("Bearer sk-or-server");
  const e = await or.upstream(MODELS[0]!, "sys", SECRET, 50).catch((x: Error) => x);
  expect(String(e)).not.toContain(SECRET);
});

describe.skipIf(!adminUrl)("managed AI on Postgres", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>, pool: pg.Pool, app: ReturnType<typeof buildApp>;
  let logs = "";
  let gate: Promise<void> = Promise.resolve();
  const fail = new Set<string>();
  let catalogDown = false;
  const auth = async (sub: string) => ({ authorization: `Bearer ${await iss.sign({ sub })}` });
  const chat = async (sub: string, prompt = SECRET, extra: Record<string, string> = {}) =>
    app.inject({ method: "POST", url: "/v1/ai/chat", headers: { ...(await auth(sub)), ...extra }, payload: { model: MODELS[0], prompt, maxTokens: 100 } });
  const userId = async (sub: string) => (await pool.query("SELECT id FROM users WHERE oidc_sub = $1", [sub])).rows[0].id as string;

  beforeAll(async () => {
    db = await freshDatabase();
    await migrate(db.url, "up");
    pool = new pg.Pool({ connectionString: db.url });
    const ai: ManagedAI = { credits: dbCredits(pool), markup: 0, prices: async () => { if (catalogDown) throw new Error("catalog 503"); return new Map(MODELS.map((m) => [m, { inPerM: 1, outPerM: 2 }])); },
      upstream: async (_m, _s, prompt) => {
        await gate;
        if (fail.has(prompt)) throw new Error(`upstream said: ${prompt}`);
        if (prompt === "huge") return { text: "big", promptTokens: 1_000_000, completionTokens: 0, costUsd: null };
        return { text: `REPLY about ${prompt}`, promptTokens: 20, completionTokens: 10, costUsd: null };
      } };
    const logStream = new Writable({ write(c, _e, cb) { logs += String(c); cb(); } });
    app = buildApp({ auth: { issuer, audience, jwks: iss.jwks }, users: dbUsers(pool), sync: memorySync(), idempotency: dbIdempotency(pool), ai, logStream });
  });
  afterAll(async () => { await app.close(); await pool.end(); await db.drop(); });

  test("no balance: 402 and nothing changes; a grant applies once", async () => {
    const r = await chat("ann");
    expect(r.statusCode).toBe(402);
    expect(r.json()).toEqual({ error: "insufficient_credits", balanceMicroUsd: 0 });
    const c = dbCredits(pool), id = await userId("ann");
    expect(await c.grant(id, 1000, "grant", "g-1")).toBe(true);
    expect(await c.grant(id, 1000, "grant", "g-1")).toBe(false);
    expect(await c.balance(id)).toBe(1000);
  });

  test("a paid call: charged what it cost, and the text is in neither the logs nor any table", async () => {
    const r = await chat("ann", SECRET, { "idempotency-key": "k-1" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ text: `REPLY about ${SECRET}`, costMicroUsd: 40, balanceMicroUsd: 960 });
    expect(logs).toContain("/v1/ai/chat");
    expect(logs).not.toContain("REPLY");
    expect(logs).not.toContain("forecasting");
    // Every text column of every table: the prompt and reply are nowhere (idempotency skipped /v1/ai).
    const cols = (await pool.query<{ t: string; c: string }>(
      "SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND data_type IN ('text', 'bytea', 'jsonb', 'json', 'character varying')")).rows;
    for (const { t, c } of cols) {
      const hit = await pool.query(`SELECT 1 FROM "${t}" WHERE convert_from(convert_to("${c}"::text, 'UTF8'), 'UTF8') LIKE '%forecasting%' LIMIT 1`);
      expect(hit.rowCount, `${t}.${c}`).toBe(0);
    }
    expect((await pool.query("SELECT 1 FROM idempotency_keys")).rowCount).toBe(0);
  });

  test("a failed provider call costs nothing and its error text isn't logged", async () => {
    fail.add("boom secret words");
    const r = await chat("ann", "boom secret words");
    expect(r.statusCode).toBe(502);
    expect(r.json()).toEqual({ error: "upstream_failed" });
    expect(await dbCredits(pool).balance(await userId("ann"))).toBe(960);
    expect(logs).not.toContain("secret words");
  });

  test("a call that costs more than its hold is charged the hold, never below zero", async () => {
    const c = dbCredits(pool);
    await chat("cat");  // creates the user
    const id = await userId("cat"), held = holdFor({ inPerM: 1, outPerM: 2 }, "huge".length + "You are a precise assistant. Reply with JSON only.".length, 100, 0);
    await c.grant(id, held, "grant", "g-cat");
    const r = await chat("cat", "huge");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ costMicroUsd: held, balanceMicroUsd: 0 });
    expect(await c.balance(id)).toBe(0);
  });

  test("unknown or :free models are refused before any hold", async () => {
    for (const model of ["someone/else", `${MODELS[0]}:free`]) {
      const r = await app.inject({ method: "POST", url: "/v1/ai/chat", headers: await auth("ann"), payload: { model, prompt: "x", maxTokens: 10 } });
      expect(r.statusCode).toBe(400);
      expect(r.json()).toEqual({ error: "unknown_model" });
    }
  });

  test("parallel calls can't both spend one balance", async () => {
    const c = dbCredits(pool);
    await chat("bob");  // creates the user
    const id = await userId("bob");
    await c.grant(id, holdFor({ inPerM: 1, outPerM: 2 }, SECRET.length + "You are a precise assistant. Reply with JSON only.".length, 100, 0), "grant", "g-bob");
    let open!: () => void;
    gate = new Promise((r) => { open = r; });
    const both = Promise.all([chat("bob"), chat("bob")]);
    await new Promise((r) => setTimeout(r, 200));
    open();
    const codes = (await both).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 402]);
    expect(await c.balance(id)).toBeGreaterThanOrEqual(0);
  });

  test("the ledger is append-only: no UPDATE, DELETE or TRUNCATE; deleting the user still removes their rows", async () => {
    await expect(pool.query("UPDATE credit_ledger SET delta = 1000000")).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM credit_ledger")).rejects.toThrow(/append-only/);
    await expect(pool.query("TRUNCATE credit_ledger")).rejects.toThrow(/append-only/);
    await chat("gone");
    const id = await userId("gone");
    await dbCredits(pool).grant(id, 5, "grant", "g-gone");
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
    expect((await pool.query("SELECT 1 FROM credit_ledger WHERE user_id = $1", [id])).rowCount).toBe(0);
  });

  test("a hold whose settle never landed is given back once it's old; a recent one is left alone", async () => {
    await chat("dan");
    const id = await userId("dan"), add = (delta: number, ref: string, age: string) =>
      pool.query("INSERT INTO credit_ledger (user_id, delta, reason, ref, created_at) VALUES ($1, $2, 'hold', $3, now() - $4::interval)", [id, delta, ref, age]);
    await dbCredits(pool).grant(id, 1000, "grant", "g-dan");
    await add(-800, "orphan-old", "1 hour");
    await add(-100, "orphan-new", "1 minute");
    const r = await chat("dan");
    expect(r.statusCode).toBe(200);
    expect(r.json().balanceMicroUsd).toBe(1000 - 100 - r.json().costMicroUsd);
    expect((await pool.query("SELECT delta FROM credit_ledger WHERE reason = 'settle' AND ref = 'orphan-old'")).rows).toEqual([{ delta: "800" }]);
  });

  test("the settle failing after a paid call: a 500 with no reply text, and the hold stays until the sweep", async () => {
    await chat("eve");
    const id = await userId("eve");
    await dbCredits(pool).grant(id, 1000, "grant", "g-eve");
    await pool.query("CREATE FUNCTION fail_settle() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.reason = 'settle' THEN RAISE EXCEPTION 'down'; END IF; RETURN NEW; END $$");
    await pool.query("CREATE TRIGGER fail_settle BEFORE INSERT ON credit_ledger FOR EACH ROW EXECUTE FUNCTION fail_settle()");
    let r;
    try { r = await chat("eve", "settle secret words"); } finally { await pool.query("DROP TRIGGER fail_settle ON credit_ledger; DROP FUNCTION fail_settle()"); }
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain("secret words");
    expect(logs).not.toContain("settle secret words");
    const held = (await pool.query("SELECT -delta AS d FROM credit_ledger WHERE user_id = $1 AND reason = 'hold'", [id])).rows.map((x) => Number(x.d));
    expect(held).toHaveLength(1);
    expect(await dbCredits(pool).balance(id)).toBe(1000 - held[0]!);  // given back by the next hold once 10 minutes old (sweep test above)
  });

  test("the price catalog being down is a 502 before any hold", async () => {
    catalogDown = true;
    const before = await dbCredits(pool).balance(await userId("ann"));
    const r = await chat("ann");
    catalogDown = false;
    expect([r.statusCode, r.json()]).toEqual([502, { error: "upstream_failed" }]);
    expect(await dbCredits(pool).balance(await userId("ann"))).toBe(before);
  });
});
