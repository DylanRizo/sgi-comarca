-- ADR-033. A pending adjustment ends once: approved, or rejected or withdrawn.
-- A rejection names its request, gives a reason and never moves money.
ALTER TABLE treasury_events
  DROP CONSTRAINT treasury_event_source,
  ADD CONSTRAINT treasury_event_source CHECK (
    ("closing_id" IS NOT NULL) = ("kind" = 'OPENING')
    AND ("financial_entry_id" IS NOT NULL) = ("kind" = 'FINANCE_ENTRY')
    AND ("sale_payment_id" IS NOT NULL) = ("kind" = 'SALE_RECEIPT')
    AND ("source_event_id" IS NULL OR "kind" IN ('ADJUSTMENT', 'CARD_CREDIT', 'ADJUSTMENT_REJECTION'))
  ),
  ADD CONSTRAINT treasury_event_rejection CHECK (
    "kind" <> 'ADJUSTMENT_REJECTION'
    OR ("source_event_id" IS NOT NULL AND length(btrim("note")) > 0
      AND "result_nio" IS NULL AND "category_id" IS NULL)
  );

-- Fails, and changes nothing, if a request already had two resolutions.
CREATE UNIQUE INDEX treasury_adjustment_resolution_once
  ON treasury_events (source_event_id)
  WHERE kind IN ('ADJUSTMENT', 'ADJUSTMENT_REJECTION') AND source_event_id IS NOT NULL;
DROP INDEX treasury_adjustment_approval_once;

CREATE OR REPLACE FUNCTION treasury_check_posting_insert() RETURNS trigger LANGUAGE plpgsql AS $$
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
    OR event_kind IN ('ACCOUNT_CREATED', 'ADJUSTMENT_REQUEST', 'ADJUSTMENT_REJECTION', 'REFERENCE_RATE')
    OR (NEW.amount = 0 AND event_kind <> 'OPENING')
    OR ((NEW.book_nio IS NOT NULL) <> (currency_code = 'USD' AND account_kind = 'CARD')) THEN
    RAISE EXCEPTION 'Invalid treasury posting or closed event' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION treasury_check_event_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'ADJUSTMENT_REJECTION' THEN
    IF NOT EXISTS (
      SELECT 1 FROM treasury_events WHERE id = NEW.source_event_id AND kind = 'ADJUSTMENT_REQUEST'
    ) THEN
      RAISE EXCEPTION 'Only an adjustment request can be rejected' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.kind NOT IN ('ACCOUNT_CREATED', 'ADJUSTMENT_REQUEST', 'REFERENCE_RATE')
    AND NOT EXISTS (SELECT 1 FROM treasury_postings WHERE event_id = NEW.id) THEN
    RAISE EXCEPTION 'Treasury event requires a posting' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
