-- ADR-027 CRM-1: customer directory foundation.
-- Additive only: no existing table, column, trigger or row is changed.

CREATE TYPE "crm_customer_kind" AS ENUM ('PERSON', 'BUSINESS');

CREATE TYPE "crm_contact_kind" AS ENUM (
  'PHONE', 'WHATSAPP', 'EMAIL', 'FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'OTHER'
);

-- One idempotency record per CRM command, shared by the web API and any other
-- caller of the CRM application services. `result` holds identifiers and
-- versions only, never personal data.
CREATE TABLE "crm_commands" (
  "id" UUID PRIMARY KEY,
  "actor_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "operation" VARCHAR(80) NOT NULL,
  "key_hash" CHAR(64) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "result" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "crm_commands_hashes" CHECK (
    "key_hash" ~ '^[0-9a-f]{64}$' AND "request_hash" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "crm_commands_actor_operation_key"
  ON "crm_commands" ("actor_user_id", "operation", "key_hash");

CREATE TRIGGER "crm_commands_immutable"
BEFORE UPDATE OR DELETE ON "crm_commands"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

-- Origin channel catalog. Rows are prepared by an explicit operator command,
-- never by this migration.
CREATE TABLE "crm_channels" (
  "id" UUID PRIMARY KEY,
  "code" VARCHAR(64) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "crm_channels_code_format" CHECK ("code" ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  CONSTRAINT "crm_channels_name_present" CHECK (length(btrim("name")) BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX "crm_channels_code_key" ON "crm_channels" ("code");
CREATE INDEX "crm_channels_active_position_idx" ON "crm_channels" ("active", "position");

CREATE TRIGGER "crm_channels_immutable_delete"
BEFORE DELETE ON "crm_channels"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

CREATE SEQUENCE "crm_customer_number_seq"
AS BIGINT
INCREMENT BY 1
MINVALUE 1
MAXVALUE 999999999
START WITH 1
CACHE 1
NO CYCLE;

CREATE TABLE "crm_customers" (
  "id" UUID PRIMARY KEY,
  "customer_number" VARCHAR(20) NOT NULL
    DEFAULT ('CLI-'::text || lpad(nextval('crm_customer_number_seq'::regclass)::text, 9, '0'::text)),
  "kind" "crm_customer_kind" NOT NULL,
  "display_name" VARCHAR(160) NOT NULL,
  "search_text" VARCHAR(2000) NOT NULL,
  "source_channel_id" UUID REFERENCES "crm_channels"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "owner_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "locality" VARCHAR(120),
  "notes" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "archived_at" TIMESTAMPTZ(6),
  "archived_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "archive_reason" VARCHAR(300),
  CONSTRAINT "crm_customers_number_format" CHECK ("customer_number" ~ '^CLI-[0-9]{9}$'),
  CONSTRAINT "crm_customers_display_name_present"
    CHECK (length(btrim("display_name")) BETWEEN 1 AND 160),
  CONSTRAINT "crm_customers_locality_present"
    CHECK ("locality" IS NULL OR length(btrim("locality")) BETWEEN 1 AND 120),
  CONSTRAINT "crm_customers_notes_length"
    CHECK ("notes" IS NULL OR length("notes") BETWEEN 1 AND 4000),
  CONSTRAINT "crm_customers_version_positive" CHECK ("version" >= 1),
  CONSTRAINT "crm_customers_archive_coherent" CHECK (
    ("archived_at" IS NULL) = ("archived_by_user_id" IS NULL)
    AND ("archived_at" IS NULL) = ("archive_reason" IS NULL)
    AND ("archive_reason" IS NULL OR length(btrim("archive_reason")) BETWEEN 1 AND 300)
  )
);

ALTER SEQUENCE "crm_customer_number_seq" OWNED BY "crm_customers"."customer_number";

CREATE UNIQUE INDEX "crm_customers_customer_number_key" ON "crm_customers" ("customer_number");
CREATE INDEX "crm_customers_archived_name_idx" ON "crm_customers" ("archived_at", "display_name");
CREATE INDEX "crm_customers_owner_archived_idx" ON "crm_customers" ("owner_user_id", "archived_at");
CREATE INDEX "crm_customers_source_channel_idx" ON "crm_customers" ("source_channel_id");

-- A customer is never deleted, and its identity, author and creation time never
-- change. Every other update advances the optimistic version by exactly one.
CREATE FUNCTION "guard_crm_customer_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."customer_number" IS DISTINCT FROM OLD."customer_number"
     OR NEW."created_by_user_id" IS DISTINCT FROM OLD."created_by_user_id"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'crm customer identity is immutable'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_customers_identity_immutable';
  END IF;
  IF NEW."version" IS DISTINCT FROM OLD."version" + 1 THEN
    RAISE EXCEPTION 'crm customer version must advance by one'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_customers_version_advances';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_customers_write_guard"
BEFORE UPDATE ON "crm_customers"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_customer_write"();

CREATE TRIGGER "crm_customers_immutable_delete"
BEFORE DELETE ON "crm_customers"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

CREATE TABLE "crm_contact_points" (
  "id" UUID PRIMARY KEY,
  "customer_id" UUID NOT NULL REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "kind" "crm_contact_kind" NOT NULL,
  "value" VARCHAR(320) NOT NULL,
  "normalized_value" VARCHAR(320) NOT NULL,
  "label" VARCHAR(60),
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removed_at" TIMESTAMPTZ(6),
  "removed_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "crm_contact_points_value_present"
    CHECK (length(btrim("value")) BETWEEN 1 AND 320 AND length("normalized_value") BETWEEN 1 AND 320),
  CONSTRAINT "crm_contact_points_label_present"
    CHECK ("label" IS NULL OR length(btrim("label")) BETWEEN 1 AND 60),
  CONSTRAINT "crm_contact_points_removal_coherent"
    CHECK (("removed_at" IS NULL) = ("removed_by_user_id" IS NULL)),
  CONSTRAINT "crm_contact_points_primary_active"
    CHECK (NOT "is_primary" OR "removed_at" IS NULL)
);

CREATE INDEX "crm_contact_points_customer_idx" ON "crm_contact_points" ("customer_id");
-- Duplicate detection is a warning, not a uniqueness rule: two people may
-- legitimately share a phone.
CREATE INDEX "crm_contact_points_lookup_idx"
  ON "crm_contact_points" ("kind", "normalized_value")
  WHERE "removed_at" IS NULL;
CREATE UNIQUE INDEX "crm_contact_points_primary_key"
  ON "crm_contact_points" ("customer_id", "kind")
  WHERE "is_primary" AND "removed_at" IS NULL;

-- A contact value is never rewritten: a correction removes the old point and
-- adds a new one, so the history of how a person was reached is preserved.
CREATE FUNCTION "guard_crm_contact_point_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."value" IS DISTINCT FROM OLD."value"
     OR NEW."normalized_value" IS DISTINCT FROM OLD."normalized_value"
     OR NEW."created_by_user_id" IS DISTINCT FROM OLD."created_by_user_id"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'crm contact point value is immutable'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_contact_points_value_immutable';
  END IF;
  IF OLD."removed_at" IS NOT NULL THEN
    RAISE EXCEPTION 'removed crm contact point is immutable'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_contact_points_removed_immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_contact_points_write_guard"
BEFORE UPDATE ON "crm_contact_points"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_contact_point_write"();

CREATE TRIGGER "crm_contact_points_immutable_delete"
BEFORE DELETE ON "crm_contact_points"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();
