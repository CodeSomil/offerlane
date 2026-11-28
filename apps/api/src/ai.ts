import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { AiChatBody, jsonSchema } from "@offerlane/contract";
// One source of truth for the curated picks (D6): the same file the Mac and libs/core read. The Dockerfile copies it.
import registry from "../../../Packages/OfferlaneCore/Sources/OfferlaneCore/Resources/providers.json" with { type: "json" };

// Managed AI credits (v4 P5.3, H2): the ONLY route where a user's text passes through the server (D3). It is opt-in per
// user (they choose it in Connect AI), off unless the deploy sets MANAGED_AI=1, sent with zero-retention routing, and the
// text is never logged or stored: not in the ledger, not in idempotency_keys (idempotency.ts skips /v1/ai), not in errors.
// Money is integer micro-dollars (1 USD = 1_000_000).

export const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
export const PRIVACY = { data_collection: "deny", zdr: true, require_parameters: true } as const;
const picks = registry.providers.find((p) => p.id === "openrouter")?.picks ?? [];
/** Curated picks only (smart and fast ids), never a :free model. */
export const MODELS: readonly string[] = [...new Set(picks.flatMap((p) => [p.id, p.fast]))].filter((m) => !m.endsWith(":free")).sort();

export type Price = { inPerM: number; outPerM: number }; // USD per million tokens = micro-USD per token
export type Reply = { text: string; promptTokens: number; completionTokens: number; costUsd: number | null };
export type ManagedAI = {
  credits: CreditStore;
  /** Live catalog prices for MODELS (a model without a readable price is refused). */
  prices: () => Promise<ReadonlyMap<string, Price>>;
  upstream: (model: string, system: string, prompt: string, maxTokens: number) => Promise<Reply>;
  /** 0.1 = 10% over cost. Set by the human (H2); 0 until then. */
  markup: number;
};
export type CreditStore = {
  balance(userId: string): Promise<number>;
  /** Takes `amount` off the balance if it covers it; null (nothing taken) otherwise. */
  hold(userId: string, amount: number, ref: string): Promise<number | null>;
  /** Gives back `held - charged` for a hold and returns the balance. */
  settle(userId: string, ref: string, held: number, charged: number): Promise<number>;
  /** Adds credit once per ref (purchase, refund, grant); false when that ref was already applied. */
  grant(userId: string, amount: number, reason: "purchase" | "grant" | "refund", ref: string): Promise<boolean>;
};

const UPSTREAM_TIMEOUT_MS = 120_000;
const ORPHAN_AFTER = "10 minutes"; // well past UPSTREAM_TIMEOUT_MS plus the settle
const CHARS_PER_TOKEN = 3; // conservative (English is ~4), so the hold over-estimates the prompt
/** Worst-case cost of a call: the whole prompt plus every allowed output token. */
export const holdFor = (p: Price, chars: number, maxTokens: number, markup: number) =>
  Math.ceil((Math.ceil(chars / CHARS_PER_TOKEN) * p.inPerM + maxTokens * p.outPerM) * (1 + markup));
/** What a finished call costs: OpenRouter's own figure when it sends one, else tokens × catalog price. */
export const chargeFor = (p: Price, r: Reply, markup: number) =>
  Math.ceil((r.costUsd !== null ? r.costUsd * 1_000_000 : r.promptTokens * p.inPerM + r.completionTokens * p.outPerM) * (1 + markup));

export function dbCredits(pool: pg.Pool): CreditStore {
  const balance = async (q: pg.Pool | pg.PoolClient, userId: string) =>
    Number((await q.query<{ b: string }>("SELECT COALESCE(SUM(delta), 0)::bigint AS b FROM credit_ledger WHERE user_id = $1", [userId])).rows[0]!.b);
  return {
    balance: (userId) => balance(pool, userId),
    async hold(userId, amount, ref) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        // One user's holds run one at a time, so two parallel calls can't both spend the same balance.
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 5))", [userId]);
        // A hold whose settle never landed (the DB failed after the call) is given back in full once no call can still be running.
        await c.query(`INSERT INTO credit_ledger (user_id, delta, reason, ref)
          SELECT h.user_id, -h.delta, 'settle', h.ref FROM credit_ledger h
          WHERE h.user_id = $1 AND h.reason = 'hold' AND h.created_at < now() - $2::interval
            AND NOT EXISTS (SELECT 1 FROM credit_ledger s WHERE s.reason = 'settle' AND s.ref = h.ref)
          ON CONFLICT DO NOTHING`, [userId, ORPHAN_AFTER]);
        const b = await balance(c, userId);
        if (b < amount) { await c.query("ROLLBACK"); return null; }
        await c.query("INSERT INTO credit_ledger (user_id, delta, reason, ref) VALUES ($1, $2, 'hold', $3)", [userId, -amount, ref]);
        await c.query("COMMIT");
        return b - amount;
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
    },
    async settle(userId, ref, held, charged) {
      await pool.query("INSERT INTO credit_ledger (user_id, delta, reason, ref) VALUES ($1, $2, 'settle', $3) ON CONFLICT DO NOTHING", [userId, held - charged, ref]);
      return balance(pool, userId);
    },
    async grant(userId, amount, reason, ref) {
      const r = await pool.query("INSERT INTO credit_ledger (user_id, delta, reason, ref) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id", [userId, amount, reason, ref]);
      return r.rowCount === 1;
    },
  };
}

/** The real OpenRouter call with the server's key. Errors carry a status only, never the upstream text (it can echo the prompt). */
export function openRouter(key: string, fetcher: typeof fetch = fetch): Pick<ManagedAI, "prices" | "upstream"> {
  let cached: { at: number; map: Map<string, Price> } | undefined;
  return {
    async prices() {
      if (cached && Date.now() - cached.at < 3_600_000) return cached.map;
      const r = await fetcher(`${OPENROUTER_BASE}/models`, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`catalog ${r.status}`);
      const data = ((await r.json()) as { data?: { id?: unknown; pricing?: { prompt?: unknown; completion?: unknown } }[] }).data ?? [];
      const num = (s: unknown) => (typeof s === "string" && /^\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s) ? Number(s) * 1_000_000 : null);
      const map = new Map<string, Price>();
      for (const m of data) {
        if (typeof m.id !== "string" || !MODELS.includes(m.id)) continue;
        const inPerM = num(m.pricing?.prompt), outPerM = num(m.pricing?.completion);
        if (inPerM !== null && outPerM !== null) map.set(m.id, { inPerM, outPerM });
      }
      cached = { at: Date.now(), map };
      return map;
    },
    async upstream(model, system, prompt, maxTokens) {
      // Bounded, so no call outlives ORPHAN_AFTER and a hung provider doesn't keep a hold and a connection open.
      const r = await fetcher(`${OPENROUTER_BASE}/chat/completions`, { method: "POST", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0.2, provider: PRIVACY, usage: { include: true },
          messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }) });
      if (!r.ok) throw new Error(`upstream ${r.status}`);
      const j = (await r.json()) as { choices?: { message?: { content?: unknown } }[]; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; cost?: unknown } };
      const text = j.choices?.[0]?.message?.content, n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
      if (typeof text !== "string" || text === "") throw new Error("upstream empty");
      return { text, promptTokens: n(j.usage?.prompt_tokens), completionTokens: n(j.usage?.completion_tokens),
        costUsd: typeof j.usage?.cost === "number" && Number.isFinite(j.usage.cost) && j.usage.cost >= 0 ? j.usage.cost : null };
    },
  };
}

const body = jsonSchema(AiChatBody);
const DEFAULT_SYSTEM = "You are a precise assistant. Reply with JSON only."; // libs/core DEFAULT_SYSTEM

// Registered inside the authenticated /v1 scope. Without `ai` (MANAGED_AI off) both routes answer 404 not_enabled,
// which is how clients learn not to offer the option.
export function aiRoutes(v1: FastifyInstance, ai: ManagedAI | undefined) {
  v1.get("/ai/credits", async (req, reply) => {
    if (!ai) return reply.code(404).send({ error: "not_enabled" });
    return { balanceMicroUsd: await ai.credits.balance(req.userId), models: MODELS };
  });
  v1.post<{ Body: { model: string; system?: string; prompt: string; maxTokens: number } }>("/ai/chat", { schema: { body }, bodyLimit: 256 * 1024 }, async (req, reply) => {
    if (!ai) return reply.code(404).send({ error: "not_enabled" });
    const { model, prompt, maxTokens } = req.body, system = req.body.system || DEFAULT_SYSTEM;
    let price;
    if (MODELS.includes(model)) {
      try { price = (await ai.prices()).get(model); } catch {
        req.log.warn("managed ai catalog failed");
        return reply.code(502).send({ error: "upstream_failed" });
      }
    }
    if (!price) return reply.code(400).send({ error: "unknown_model" });
    const held = holdFor(price, system.length + prompt.length, maxTokens, ai.markup), ref = randomUUID();
    const left = await ai.credits.hold(req.userId, held, ref);
    if (left === null) return reply.code(402).send({ error: "insufficient_credits", balanceMicroUsd: await ai.credits.balance(req.userId) });
    let r: Reply;
    try { r = await ai.upstream(model, system, prompt, maxTokens); } catch {
      await ai.credits.settle(req.userId, ref, held, 0);  // a failed call costs nothing
      req.log.warn("managed ai upstream failed");  // no detail: upstream errors can quote the prompt
      return reply.code(502).send({ error: "upstream_failed" });
    }
    // Never more than the hold the user's balance covered: the estimate can run short (CJK, emoji, code, a pricier zdr
    // provider), and the server absorbs that rather than letting parallel calls overdraw.
    const cost = Math.min(chargeFor(price, r, ai.markup), held);
    const balance = await ai.credits.settle(req.userId, ref, held, cost);
    return { text: r.text, costMicroUsd: cost, balanceMicroUsd: balance };
  });
}
