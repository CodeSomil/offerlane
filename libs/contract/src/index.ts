// The API contract (P2.8): one zod schema per request/response shape. apps/api validates with these,
// scripts/gen.ts turns them into openapi.json (+ the TS client types), and the Swift client is generated from that file.
import { extendZodWithOpenApi, OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import type { paths } from "./schema.js";

extendZodWithOpenApi(z);

/** The fixed list from docs/v4/SYNC_CRYPTO.md (also a DB CHECK): caps each user at KINDS.length x 8 MiB. */
export const KINDS = ["keyring", "profile", "resumes", "applications", "contacts", "settings"] as const;
/** The six public ATS job-board APIs (apps/api/src/ats.ts). */
export const ATS = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "workday"] as const;

// Requests. Strict objects: unknown fields are a 400, not silently dropped.
export const SyncParams = z.object({ kind: z.enum(KINDS) });
export const SyncPutBody = z.strictObject({
  keyId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), // an opaque id; no room for names or control bytes
  ciphertext: z.string().min(4).openapi({ description: "Standard base64 (padded) of the client-encrypted blob, at most 8 MiB decoded." }),
});
export const JobsQuery = z.strictObject({
  q: z.string().min(1).max(200).optional().openapi({ description: "Full-text search (websearch syntax) over title, company and description." }),
  location: z.string().min(1).max(100).optional(),
  remote: z.boolean().optional(),
  ats: z.enum(ATS).optional(),
  posted_since: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).optional().openapi({ description: "YYYY-MM-DD; must be a real day." }),
  limit: z.int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(200).optional().openapi({ description: "The `next` value of the previous page." }),
});
/** Managed AI credits (v4 P5.3): the one route where text passes the server. Limits keep one call bounded. */
export const AiChatBody = z.strictObject({
  model: z.string().min(1).max(100).openapi({ description: "One of GET /v1/ai/credits `models`." }),
  system: z.string().max(20_000).optional(),
  prompt: z.string().min(1).max(200_000),
  maxTokens: z.int().min(1).max(8000),
});
/** Credit packs (v4 P5.4): the server maps each to its price; the client never sends an amount. */
export const PACKS = ["usd5", "usd10", "usd20"] as const;
export type Pack = (typeof PACKS)[number];
export const BillingCheckoutBody = z.strictObject({ pack: z.enum(PACKS) });

// Responses. Error codes are a closed list per response: a new code is an API change (old clients can't decode it).
const errorBody = <const C extends readonly [string, ...string[]]>(codes: C) => z.object({ error: z.enum(codes) });
export const Health = z.object({ ok: z.literal(true) }).openapi("Health");
export const Me = z.object({ id: z.string() }).openapi("Me");
export const SyncBlob = z.object({ version: z.int().min(1), keyId: z.string(), ciphertext: z.string() }).openapi("SyncBlob");
export const SyncPutResult = z.object({ version: z.int().min(1) }).openapi("SyncPutResult");
export const Job = z.object({
  id: z.string(), ats: z.enum(ATS), title: z.string(), company: z.string(), location: z.string(), remote: z.boolean(),
  url: z.string(), applyUrl: z.string(), description: z.string(),
  postedAt: z.string().nullable().openapi({ description: "YYYY-MM-DD (UTC), or null when the board gives no date." }),
}).openapi("Job");
export const JobPage = z.object({ items: z.array(Job), next: z.string().nullable() }).openapi("JobPage");
const micro = z.int().openapi({ description: "Micro-dollars (1 USD = 1000000)." });
export const AiCredits = z.object({ balanceMicroUsd: micro, models: z.array(z.string()) }).openapi("AiCredits");
export const BillingCheckout = z.object({ url: z.string().openapi({ description: "Stripe Checkout page; open it in the browser." }) }).openapi("BillingCheckout");
export const AiChatResult = z.object({ text: z.string(), costMicroUsd: micro, balanceMicroUsd: micro }).openapi("AiChatResult");

/** Fastify's ajv takes JSON Schema; "input" keeps defaulted fields optional (limit). */
export const jsonSchema = (s: z.ZodType) => z.toJSONSchema(s, { target: "draft-7", io: "input" });

const json = (schema: z.ZodType, description: string, headers?: z.ZodObject) =>
  ({ description, content: { "application/json": { schema } }, ...(headers ? { headers } : {}) });
const err = <const C extends readonly [string, ...string[]]>(description: string, codes: C, headers?: z.ZodObject) => json(errorBody(codes), description, headers);
const etag = z.string().openapi({ description: 'The blob version, as "v<n>".', example: '"v3"' });
// A retried PUT with the same Idempotency-Key gets the stored response back, marked with this header.
const replayed = z.literal("true").optional().openapi({ description: "Present when this is the stored answer to an earlier request with the same Idempotency-Key." });
const authed = {
  401: err("Missing, invalid or expired bearer token.", ["unauthorized"], z.object({ "www-authenticate": z.string() })),
  429: err("Per-user rate limit.", ["rate_limited"], z.object({ "retry-after": z.string().openapi({ description: "Seconds to wait." }) })),
  500: err("Internal error; no detail is ever sent.", ["internal"]),
};

export function openapiDocument() {
  const r = new OpenAPIRegistry();
  const bearer = r.registerComponent("securitySchemes", "bearer", { type: "http", scheme: "bearer", bearerFormat: "JWT" });
  const security = [{ [bearer.name]: [] }];
  r.registerPath({ method: "get", path: "/healthz", operationId: "health", responses: { 200: json(Health, "Up.") } });
  r.registerPath({
    method: "get", path: "/readyz", operationId: "ready",
    responses: { 200: json(Health, "Ready: the database answers and its newest migration is applied."), 503: err("Not ready; take this instance out of rotation.", ["not_ready"]) },
  });
  r.registerPath({ method: "get", path: "/v1/me", operationId: "getMe", security, responses: { 200: json(Me, "The caller's opaque user id."), ...authed } });
  r.registerPath({
    method: "get", path: "/v1/sync/{kind}", operationId: "getSync", security, request: { params: SyncParams },
    responses: { 200: json(SyncBlob, "The stored ciphertext.", z.object({ etag })), 400: err("Unknown kind.", ["bad_request"]), 404: err("Nothing stored yet.", ["not_found"]), ...authed },
  });
  r.registerPath({
    method: "put", path: "/v1/sync/{kind}", operationId: "putSync", security,
    request: {
      params: SyncParams,
      headers: z.object({
        "if-match": z.string().regex(/^"v[1-9]\d{0,15}"$/).optional().openapi({ description: 'Replace: the version you read, "v<n>". Send this or If-None-Match.' }),
        "if-none-match": z.literal("*").optional().openapi({ description: "Create only." }),
        "idempotency-key": z.string().regex(/^[\x21-\x7e]{1,255}$/).optional().openapi({ description: "Safe retries for 24 h. Use a new key after a 4xx." }),
      }),
      body: { content: { "application/json": { schema: SyncPutBody } } },
    },
    responses: {
      200: json(SyncPutResult, "Stored; the server set the new version.", z.object({ etag, "idempotent-replayed": replayed })),
      400: err("Bad body, base64, precondition or Idempotency-Key.", ["bad_request", "bad_precondition", "bad_ciphertext", "bad_idempotency_key"], z.object({ "idempotent-replayed": replayed })),
      409: json(z.object({
        error: z.enum(["conflict", "idempotency_key_in_flight"]),
        version: z.int().nullable().optional().openapi({ description: "`conflict` only: the current version (null if the blob doesn't exist)." }),
      }), "Version conflict, or the same Idempotency-Key is still running.", z.object({ "idempotent-replayed": replayed })),
      413: err("Ciphertext over 8 MiB.", ["too_large"], z.object({ "idempotent-replayed": replayed })),
      415: err("Body is not JSON.", ["unsupported_media_type"]),
      422: err("Idempotency-Key reused for a different request.", ["idempotency_key_reused"]),
      428: err("Neither If-Match nor If-None-Match.", ["precondition_required"], z.object({ "idempotent-replayed": replayed })),
      ...authed,
    },
  });
  r.registerPath({
    method: "get", path: "/v1/jobs", operationId: "listJobs", security, request: { query: JobsQuery },
    responses: { 200: json(JobPage, "One page, newest first."), 400: err("Bad filter or cursor.", ["bad_request", "bad_cursor"]), ...authed },
  });
  const off = err("Managed AI credits are off on this server.", ["not_enabled"]);
  r.registerPath({
    method: "get", path: "/v1/ai/credits", operationId: "getAiCredits", security,
    responses: { 200: json(AiCredits, "Balance and the models credits can pay for."), 404: off, ...authed },
  });
  r.registerPath({
    method: "post", path: "/v1/ai/chat", operationId: "aiChat", security,
    description: "Zero-retention routing; the text is never logged or stored, and Idempotency-Key is ignored here.",
    request: { body: { content: { "application/json": { schema: AiChatBody } } } },
    responses: {
      200: json(AiChatResult, "The reply and what it cost."),
      400: err("Bad body, or a model credits can't pay for.", ["bad_request", "unknown_model"]),
      402: json(z.object({ error: z.enum(["insufficient_credits"]), balanceMicroUsd: micro }), "The balance doesn't cover this call's worst case."),
      404: off,
      415: err("Body is not JSON.", ["unsupported_media_type"]),
      502: err("The AI provider failed; nothing was charged.", ["upstream_failed"]),
      ...authed,
    },
  });
  r.registerPath({
    method: "post", path: "/v1/billing/checkout", operationId: "billingCheckout", security,
    description: "Starts a Stripe Checkout for a credit pack. Credits arrive once Stripe confirms payment (webhook), not on return. Idempotency-Key is ignored here.",
    request: { body: { content: { "application/json": { schema: BillingCheckoutBody } } } },
    responses: {
      200: json(BillingCheckout, "The Checkout page to open."),
      400: err("Bad body or unknown pack.", ["bad_request"]),
      404: err("Purchases are off on this server.", ["not_enabled"]),
      415: err("Body is not JSON.", ["unsupported_media_type"]),
      502: err("Stripe failed; nothing was charged.", ["upstream_failed"]),
      ...authed,
    },
  });
  r.registerPath({
    method: "post", path: "/stripe/webhook", operationId: "stripeWebhook",
    description: "Called by Stripe only; the Stripe-Signature header (HMAC of the raw body) is the auth. A paid Checkout Session grants its pack once.",
    request: { headers: z.object({ "stripe-signature": z.string() }), body: { content: { "application/json": { schema: z.object({ type: z.string() }).loose() } } } },
    responses: {
      200: json(z.object({ received: z.literal(true) }), "Accepted (also for events that grant nothing)."),
      400: err("Missing, wrong or stale signature, or a body that isn't JSON.", ["bad_signature", "bad_request"]),
      404: err("Purchases are off on this server.", ["not_enabled"]),
      415: err("Body is not JSON.", ["unsupported_media_type"]),
      500: err("Internal error; Stripe retries.", ["internal"]),
    },
  });
  return new OpenApiGeneratorV31(r.definitions).generateDocument({
    openapi: "3.1.0",
    info: { title: "Offerlane API", version: "1", description: "Sync blobs are end-to-end encrypted; the server never sees readable resume or profile text." },
  });
}

export { apiClient } from "./client.js";
export type { paths };
