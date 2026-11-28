# P5 Growth plan (approved by the human 2026-11-28: H1–H4 as proposed)

Scope comes from OFFERLANE_V4.md P5, D3 and D6. Gate from the playbook: legal review is done before anyone is charged.

## Facts that shape the plan
- The Mac already has text interview prep: OfferlaneCore `InterviewPrep` (questions, STAR stories from resume bullets only, Guard-checked mock feedback) and App/Sources/Main/InterviewView.swift.
- The web nav has an "interview" item but no view.
- AI calls are client-side with the user's own key (libs/core/src/ai.ts, OpenRouter with `OPENROUTER_PRIVACY`). There is no server AI route and no billing code.

## Decisions (approved)
H1. Voice: on-device speech only. Mac: SFSpeechRecognizer with `requiresOnDeviceRecognition` (refuses when unavailable → typing), AVSpeechSynthesizer reads questions. Web: speechSynthesis reads questions; answers stay typed (Chrome's SpeechRecognition sends audio to Google). No audio is stored.
H2. Managed credits: opt-in `POST /v1/ai/chat` proxy, curated OpenRouter picks only, `OPENROUTER_PRIVACY` always sent, max-token cap, live catalog prices, prompt bodies never logged. Off unless the server enables it. Markup defaults to 0 until the human sets it. This is the only route where text passes the server (D3), so it needs its own terms.
H3. Billing: Stripe Checkout + webhook, no new dependency (fetch + node:crypto HMAC). Test mode only; a live key is refused until `LEGAL_APPROVED` is set.
H4. Mobile (iOS/Android): no credits and no purchase UI for now (store rules on digital goods).

## Tasks (one commit each, `v4 P5.<t>`)
P5.1 libs/core/src/interview.ts (port of InterviewPrep, parity tests) + web Interview view (Questions / STAR stories / Mock), axe in both themes.
P5.2 Voice mock interviews: Mac (H1) + web spoken questions. Editable transcript before feedback. Fake recognizer in tests.
P5.3 API credits: append-only ledger, the proxy, rate limit, idempotent debit, no-prompt-in-logs test.
P5.4 Billing: Checkout session, signed webhook granting credits once, live-key refusal.
P5.5 "Managed credits" as a third choice in Connect AI (web + Mac), shown only when the server advertises it.
P5.6 Full scripts/test.sh, fresh-subagent review, handoff.

## Human blockers
Stripe account and keys; hosting of the server OpenRouter key; legal text (managed-credit terms, privacy policy, refunds); price and markup.
