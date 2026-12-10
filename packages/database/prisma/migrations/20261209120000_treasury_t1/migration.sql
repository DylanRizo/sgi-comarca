CREATE TYPE "treasury_currency" AS ENUM ('NIO', 'USD');
CREATE TYPE "treasury_account_kind" AS ENUM ('CASH', 'BANK', 'CARD', 'PARTNER_RECEIVABLE');
CREATE TYPE "treasury_event_kind" AS ENUM (
  'ACCOUNT_CREATED', 'OPENING', 'TRANSFER', 'CARD_PAYMENT', 'CARD_EXPENSE',
  'CARD_PURCHASE', 'CARD_FEE', 'CARD_CREDIT', 'PERSONAL_CHARGE',
  'PARTNER_REIMBURSEMENT', 'FINANCE_ENTRY', 'SALE_RECEIPT', 'ADJUSTMENT',
  'ADJUSTMENT_REQUEST', 'REFERENCE_RATE'
);

CREATE TABLE "treasury_accounts" (
  "id" UUID PRIMARY KEY,
  "name" VARCHAR(100) NOT NULL UNIQUE,
  "kind" "treasury_account_kind" NOT NULL,
  "holder_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT treasury_required_holder CHECK (
    "kind" NOT IN ('CASH', 'PARTNER_RECEIVABLE') OR "holder_user_id" IS NOT NULL
  ),
  CONSTRAINT treasury_account_name CHECK (length(btrim("name")) BETWEEN 1 AND 100)
);

CREATE UNIQUE INDEX treasury_holder_account_kind_key
  ON treasury_accounts (holder_user_id, kind)
  WHERE kind IN ('CASH', 'PARTNER_RECEIVABLE');

CREATE TABLE "treasury_pockets" (
  "id" UUID PRIMARY KEY,
  "account_id" UUID NOT NULL REFERENCES "treasury_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "currency" "treasury_currency" NOT NULL,
  UNIQUE ("account_id", "currency")
);

CREATE TABLE "treasury_events" (
  "id" UUID PRIMARY KEY,
  "kind" "treasury_event_kind" NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "key_hash" CHAR(64) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "note" VARCHAR(400) NOT NULL,
  "closing_id" UUID UNIQUE REFERENCES "daily_closings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "financial_entry_id" UUID UNIQUE REFERENCES "financial_entries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "category_id" UUID REFERENCES "financial_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "sale_payment_id" UUID UNIQUE REFERENCES "sale_payments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "source_event_id" UUID REFERENCES "treasury_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "adjustment_pocket_id" UUID REFERENCES "treasury_pockets"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "adjustment_amount" DECIMAL(18,2),
  "reference_rate" DECIMAL(26,12),
  "result_nio" DECIMAL(18,2),
  "exchange_difference_nio" DECIMAL(18,2),
  UNIQUE ("actor_user_id", "key_hash"),
  CONSTRAINT treasury_event_source CHECK (
    ("closing_id" IS NOT NULL) = ("kind" = 'OPENING')
    AND ("financial_entry_id" IS NOT NULL) = ("kind" = 'FINANCE_ENTRY')
    AND ("sale_payment_id" IS NOT NULL) = ("kind" = 'SALE_RECEIPT')
    AND ("source_event_id" IS NULL OR "kind" IN ('ADJUSTMENT', 'CARD_CREDIT'))
  ),
  CONSTRAINT treasury_event_adjustment CHECK (
    ("adjustment_amount" IS NOT NULL) = ("kind" = 'ADJUSTMENT_REQUEST')
    AND ("adjustment_pocket_id" IS NOT NULL) = ("kind" = 'ADJUSTMENT_REQUEST')
    AND ("adjustment_amount" IS NULL OR "adjustment_amount" <> 0)
  ),
  CONSTRAINT treasury_event_rate CHECK (
    ("reference_rate" IS NULL OR ("reference_rate" > 0 AND "kind" IN ('REFERENCE_RATE', 'CARD_PAYMENT')))
    AND ("kind" <> 'REFERENCE_RATE' OR "reference_rate" IS NOT NULL)
  ),
  CONSTRAINT treasury_event_fx CHECK ("exchange_difference_nio" IS NULL OR "kind" = 'CARD_PAYMENT'),
  CONSTRAINT treasury_event_hashes CHECK ("key_hash" ~ '^[0-9a-f]{64}$' AND "request_hash" ~ '^[0-9a-f]{64}$')
);

CREATE INDEX treasury_events_kind_occurred_at_idx ON treasury_events (kind, occurred_at);
CREATE INDEX treasury_events_source_event_id_idx ON treasury_events (source_event_id);
CREATE UNIQUE INDEX treasury_opening_once ON treasury_events (kind) WHERE kind = 'OPENING';
CREATE UNIQUE INDEX treasury_adjustment_approval_once
  ON treasury_events (source_event_id) WHERE kind = 'ADJUSTMENT' AND source_event_id IS NOT NULL;

CREATE TABLE "treasury_postings" (
  "id" UUID PRIMARY KEY,
  "event_id" UUID NOT NULL REFERENCES "treasury_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "pocket_id" UUID NOT NULL REFERENCES "treasury_pockets"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "amount" DECIMAL(18,2) NOT NULL,
  "book_nio" DECIMAL(18,2),
  UNIQUE ("event_id", "pocket_id")
);

CREATE INDEX treasury_postings_pocket_id_idx ON treasury_postings (pocket_id);

CREATE FUNCTION treasury_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Treasury records are immutable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER treasury_accounts_immutable BEFORE UPDATE OR DELETE ON treasury_accounts
  FOR EACH ROW EXECUTE FUNCTION treasury_reject_change();
CREATE TRIGGER treasury_pockets_immutable BEFORE UPDATE OR DELETE ON treasury_pockets
  FOR EACH ROW EXECUTE FUNCTION treasury_reject_change();
CREATE TRIGGER treasury_events_immutable BEFORE UPDATE OR DELETE ON treasury_events
  FOR EACH ROW EXECUTE FUNCTION treasury_reject_change();
CREATE TRIGGER treasury_postings_immutable BEFORE UPDATE OR DELETE ON treasury_postings
  FOR EACH ROW EXECUTE FUNCTION treasury_reject_change();

CREATE FUNCTION treasury_check_posting_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  event_version xid;
  event_kind treasury_event_kind;
  currency_code treasury_currency;
  account_kind treasury_account_kind;
BEGIN
  SELECT xmin, kind INTO event_version, event_kind FROM treasury_events WHERE id = NEW.event_id;
  SELECT pocket.currency, account.kind INTO currency_code, account_kind
    FROM treasury_pockets pocket JOIN treasury_accounts account ON account.id = pocket.account_id
    WHERE pocket.id = NEW.pocket_id;
  IF event_version IS DISTINCT FROM pg_current_xact_id()::xid
    OR event_kind IN ('ACCOUNT_CREATED', 'ADJUSTMENT_REQUEST', 'REFERENCE_RATE')
    OR (NEW.amount = 0 AND event_kind <> 'OPENING')
    OR ((NEW.book_nio IS NOT NULL) <> (currency_code = 'USD' AND account_kind = 'CARD')) THEN
    RAISE EXCEPTION 'Invalid treasury posting or closed event' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER treasury_postings_append BEFORE INSERT ON treasury_postings
  FOR EACH ROW EXECUTE FUNCTION treasury_check_posting_insert();

CREATE FUNCTION treasury_check_event_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind NOT IN ('ACCOUNT_CREATED', 'ADJUSTMENT_REQUEST', 'REFERENCE_RATE')
    AND NOT EXISTS (SELECT 1 FROM treasury_postings WHERE event_id = NEW.id) THEN
    RAISE EXCEPTION 'Treasury event requires a posting' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER treasury_event_ledger AFTER INSERT ON treasury_events
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION treasury_check_event_ledger();

INSERT INTO financial_categories (id, code, name, entry_type, active, updated_at)
VALUES
  (gen_random_uuid(), 'TREASURY_FX_LOSS', 'Diferencial cambiario · Pérdida', 'EXPENSE', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'TREASURY_FX_GAIN', 'Diferencial cambiario · Ganancia', 'INCOME', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'TREASURY_BANK_FEE', 'Costos financieros de tarjeta', 'EXPENSE', true, CURRENT_TIMESTAMP)
ON CONFLICT (code) DO NOTHING;
