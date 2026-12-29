-- ADR-033. PostgreSQL cannot use a new enum value in the transaction that adds
-- it, so the rules that name this one are in the next migration.
ALTER TYPE "treasury_event_kind" ADD VALUE 'ADJUSTMENT_REJECTION';
