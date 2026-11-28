-- Up Migration
-- v4 P5.6: the ledger is append-only for deletes too. A row goes only when its user is deleted (the ON DELETE CASCADE
-- from users runs inside the foreign key's own trigger, so pg_trigger_depth() > 1); a direct DELETE or TRUNCATE is refused.
CREATE FUNCTION credit_ledger_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'credit_ledger is append-only';
END $$;
CREATE TRIGGER credit_ledger_no_delete BEFORE DELETE ON credit_ledger FOR EACH ROW EXECUTE FUNCTION credit_ledger_no_delete();
CREATE TRIGGER credit_ledger_no_truncate BEFORE TRUNCATE ON credit_ledger FOR EACH STATEMENT EXECUTE FUNCTION credit_ledger_no_delete();

-- Down Migration
DROP TRIGGER credit_ledger_no_truncate ON credit_ledger;
DROP TRIGGER credit_ledger_no_delete ON credit_ledger;
DROP FUNCTION credit_ledger_no_delete();
