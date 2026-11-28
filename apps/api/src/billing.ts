import type { FastifyInstance } from "fastify";
import { createHmac, timingSafeEqual } from "node:crypto";
import { BillingCheckoutBody, jsonSchema, PACKS, type Pack } from "@offerlane/contract";
import type { CreditStore } from "./ai.js";

// Billing (v4 P5.4, H3): Stripe Checkout buys managed AI credits. No Stripe SDK: one fetch and an HMAC check.
// Test mode only until the human sets LEGAL_APPROVED=1 (stripeKeyAllowed, checked by server.ts at startup).
// A paid session grants credits once: the ledger ref is the Checkout Session id, so Stripe's retries are no-ops.

/** Micro-dollars of credit per pack. One credit dollar costs one dollar (markup lives in AI_MARKUP). */
// SHORTCUT: fixed 5/10/20 USD packs, price = credit; the human sets the real prices before launch.
export const PACK_MICRO: Record<Pack, number> = { usd5: 5_000_000, usd10: 10_000_000, usd20: 20_000_000 };
const cents = (p: Pack) => PACK_MICRO[p] / 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOLERANCE_S = 300; // Stripe's default replay window

/** Only Stripe's own Checkout page is handed to a client to open. */
export function isStripeCheckout(u: unknown): u is string {
  try { const x = new URL(String(u)); return typeof u === "string" && x.protocol === "https:" && x.host === "checkout.stripe.com" && !x.username && !x.password; } catch { return false; }
}

export type Billing = {
  /** Creates a Checkout Session for one pack and returns its URL. Throws (status only) when Stripe fails. */
  checkout(userId: string, pack: Pack): Promise<string>;
  webhookSecret: string;
  /** True for a live key: only events of the same mode grant credits. */
  live: boolean;
};

/** A test key always; a live key only once the legal review is done (the P5 gate). */
export function stripeKeyAllowed(key: string, legalApproved: boolean): boolean {
  if (/^(sk|rk)_test_\w+$/.test(key)) return true;
  return /^(sk|rk)_live_\w+$/.test(key) && legalApproved;
}

export function stripe(key: string, returnUrl: string, webhookSecret: string, fetcher: typeof fetch = fetch): Billing {
  return {
    webhookSecret,
    live: /^(sk|rk)_live_/.test(key),
    async checkout(userId, pack) {
      const form = new URLSearchParams({
        mode: "payment",
        "payment_method_types[0]": "card",  // card only: no delayed methods, so "completed" means paid
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": String(cents(pack)),
        "line_items[0][price_data][product_data][name]": `Offerlane AI credits ($${cents(pack) / 100})`,
        client_reference_id: userId,
        "metadata[userId]": userId,
        "metadata[pack]": pack,
        success_url: `${returnUrl}?credits=done`,
        cancel_url: `${returnUrl}?credits=cancelled`,
      });
      const r = await fetcher("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST", body: form, signal: AbortSignal.timeout(15_000),
        headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" },
      });
      if (!r.ok) throw new Error(`stripe ${r.status}`);
      const url = ((await r.json()) as { url?: unknown }).url;
      if (!isStripeCheckout(url)) throw new Error("stripe: no url");
      return url;
    },
  };
}

/** Stripe-Signature: `t=<unix>,v1=<hex HMAC-SHA256 of "t.body">` (several v1 entries while a secret rotates). */
export function verifyStripeSignature(raw: Buffer, header: string | undefined, secret: string, nowS = Date.now() / 1000): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("=", 2) as [string, string?]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!Number.isInteger(t) || Math.abs(nowS - t) > TOLERANCE_S) return false;
  const want = createHmac("sha256", secret).update(`${t}.`).update(raw).digest();
  return parts.some(([k, v]) => {
    if (k !== "v1" || !v || !/^[0-9a-f]{64}$/.test(v)) return false;
    return timingSafeEqual(Buffer.from(v, "hex"), want);
  });
}

type Session = { id?: unknown; payment_status?: unknown; client_reference_id?: unknown; metadata?: { userId?: unknown; pack?: unknown }; amount_total?: unknown; currency?: unknown };

/** The pack and user a paid session buys for, or null when it isn't one of ours (or doesn't add up). */
export function paidPack(s: Session): { userId: string; pack: Pack; ref: string } | null {
  const pack = s.metadata?.pack as Pack, userId = s.client_reference_id;
  if (s.payment_status !== "paid" || typeof s.id !== "string" || !/^cs_[A-Za-z0-9_]{1,120}$/.test(s.id)) return null;
  if (!(PACKS as readonly unknown[]).includes(pack) || typeof userId !== "string" || !UUID.test(userId) || s.metadata?.userId !== userId) return null;
  // Belt and braces: the amount Stripe charged must be the pack's price, in USD.
  if (s.amount_total !== cents(pack) || s.currency !== "usd") return null;
  return { userId, pack, ref: s.id };
}

// Without billing (or without managed AI) checkout answers 404 not_enabled, like /v1/ai.
export function billingRoutes(v1: FastifyInstance, billing: Billing | undefined) {
  v1.post<{ Body: { pack: Pack } }>("/billing/checkout", { schema: { body: jsonSchema(BillingCheckoutBody) } }, async (req, reply) => {
    if (!billing) return reply.code(404).send({ error: "not_enabled" });
    try {
      return { url: await billing.checkout(req.userId, req.body.pack) };
    } catch {
      req.log.warn("stripe checkout failed");
      return reply.code(502).send({ error: "upstream_failed" });
    }
  });
}

// Outside /v1: Stripe has no bearer, the signature is the auth. The raw body is needed for the HMAC, so this scope
// (and only this scope) parses JSON as a Buffer.
export function stripeWebhook(app: FastifyInstance, billing: Billing | undefined, credits: CreditStore | undefined) {
  app.register(async (s) => {
    s.removeAllContentTypeParsers();  // JSON only, as raw bytes (text/plain would otherwise arrive as a string)
    s.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    s.post("/stripe/webhook", { bodyLimit: 256 * 1024 }, async (req, reply) => {
      if (!billing || !credits) return reply.code(404).send({ error: "not_enabled" });
      const raw = req.body as Buffer;
      const sig = req.headers["stripe-signature"];
      if (!verifyStripeSignature(raw, typeof sig === "string" ? sig : undefined, billing.webhookSecret)) return reply.code(400).send({ error: "bad_signature" });
      let ev: { type?: unknown; livemode?: unknown; data?: { object?: Session } };
      try { ev = JSON.parse(raw.toString("utf8")); } catch { return reply.code(400).send({ error: "bad_request" }); }
      if (ev.type !== "checkout.session.completed" && ev.type !== "checkout.session.async_payment_succeeded") return { received: true };
      // A test-mode event never grants on a live server (or the reverse), whichever endpoint secret it came with.
      if (ev.livemode !== billing.live) { req.log.warn("stripe event from the other mode ignored"); return { received: true }; }
      const paid = paidPack(ev.data?.object ?? {});
      if (!paid) { req.log.warn("stripe session ignored"); return { received: true }; }
      try {
        await credits.grant(paid.userId, PACK_MICRO[paid.pack], "purchase", paid.ref);
      } catch (e) {
        // The account was deleted after paying: nothing to credit, and a retry can't fix it. Refund by hand.
        if ((e as { code?: string }).code === "23503") { req.log.warn("stripe purchase for a deleted user"); return { received: true }; }
        throw e;  // 500: Stripe retries
      }
      return { received: true };
    });
  });
}
