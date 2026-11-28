-- Up Migration
-- v4 P5.3: managed AI credits, an append-only ledger in micro-dollars. No text column: D3 holds (no prompt, reply or model).
-- The balance is SUM(delta). ref ties a hold to its settle, and makes a purchase or grant apply once (UNIQUE (reason, ref)).
CREATE TABLE credit_ledger (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  delta bigint NOT NULL,
  reason text NOT NULL CHECK (reason IN ('purchase', 'grant', 'refund', 'hold', 'settle')),
  ref text NOT NULL CHECK (ref ~ '^[A-Za-z0-9_:.-]{1,128}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reason, ref)
);
CREATE INDEX credit_ledger_user ON credit_ledger (user_id);
-- Rows are never changed. Deleting is still allowed: account deletion cascades from users.
CREATE FUNCTION credit_ledger_no_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'credit_ledger is append-only'; END $$;
CREATE TRIGGER credit_ledger_append_only BEFORE UPDATE ON credit_ledger FOR EACH ROW EXECUTE FUNCTION credit_ledger_no_update();

-- Down Migration
DROP TABLE credit_ledger;
DROP FUNCTION credit_ledger_no_update();
