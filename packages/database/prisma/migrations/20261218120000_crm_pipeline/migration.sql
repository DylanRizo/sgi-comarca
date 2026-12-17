-- ADR-027 CRM-2: sales pipeline, interactions and follow-ups.
-- Additive only: no existing table, column, trigger or row is changed.

CREATE TYPE "crm_pipeline_outcome" AS ENUM ('OPEN', 'WON', 'LOST');

CREATE TYPE "crm_interaction_kind" AS ENUM (
  'CALL', 'WHATSAPP', 'MARKETPLACE', 'FACEBOOK', 'INSTAGRAM', 'TIKTOK',
  'EMAIL', 'IN_PERSON', 'NOTE'
);

CREATE TYPE "crm_interaction_direction" AS ENUM ('INBOUND', 'OUTBOUND', 'INTERNAL');

CREATE TYPE "crm_record_channel" AS ENUM ('WEB', 'MCP', 'INTEGRATION');

CREATE TYPE "crm_follow_up_status" AS ENUM ('PENDING', 'DONE', 'CANCELLED');

-- Stage catalog, prepared by an explicit operator command. A stage's code and
-- outcome never change, because opportunities derive their status from it.
CREATE TABLE "crm_pipeline_stages" (
  "id" UUID PRIMARY KEY,
  "code" VARCHAR(64) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "outcome" "crm_pipeline_outcome" NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "crm_pipeline_stages_code_format" CHECK ("code" ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  CONSTRAINT "crm_pipeline_stages_name_present" CHECK (length(btrim("name")) BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX "crm_pipeline_stages_code_key" ON "crm_pipeline_stages" ("code");
CREATE INDEX "crm_pipeline_stages_active_position_idx" ON "crm_pipeline_stages" ("active", "position");

CREATE FUNCTION "guard_crm_pipeline_stage_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."code" IS DISTINCT FROM OLD."code"
     OR NEW."outcome" IS DISTINCT FROM OLD."outcome"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'crm pipeline stage identity is immutable'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_pipeline_stages_identity_immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_pipeline_stages_write_guard"
BEFORE UPDATE ON "crm_pipeline_stages"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_pipeline_stage_write"();

CREATE TRIGGER "crm_pipeline_stages_immutable_delete"
BEFORE DELETE ON "crm_pipeline_stages"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

CREATE SEQUENCE "crm_opportunity_number_seq"
AS BIGINT
INCREMENT BY 1
MINVALUE 1
MAXVALUE 999999999
START WITH 1
CACHE 1
NO CYCLE;

CREATE TABLE "crm_opportunities" (
  "id" UUID PRIMARY KEY,
  "opportunity_number" VARCHAR(20) NOT NULL
    DEFAULT ('OPO-'::text || lpad(nextval('crm_opportunity_number_seq'::regclass)::text, 9, '0'::text)),
  "customer_id" UUID NOT NULL REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "title" VARCHAR(160) NOT NULL,
  "stage_id" UUID NOT NULL REFERENCES "crm_pipeline_stages"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "status" "crm_pipeline_outcome" NOT NULL,
  "owner_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "estimated_amount" DECIMAL(18,2),
  "currency_code" VARCHAR(3) NOT NULL DEFAULT 'NIO',
  "expected_close_date" DATE,
  "lost_reason" VARCHAR(300),
  "stage_entered_at" TIMESTAMPTZ(6) NOT NULL,
  "closed_at" TIMESTAMPTZ(6),
  "closed_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "crm_opportunities_number_format" CHECK ("opportunity_number" ~ '^OPO-[0-9]{9}$'),
  CONSTRAINT "crm_opportunities_title_present" CHECK (length(btrim("title")) BETWEEN 1 AND 160),
  CONSTRAINT "crm_opportunities_amount_nonnegative"
    CHECK ("estimated_amount" IS NULL OR "estimated_amount" >= 0),
  CONSTRAINT "crm_opportunities_currency" CHECK ("currency_code" = 'NIO'),
  CONSTRAINT "crm_opportunities_version_positive" CHECK ("version" >= 1),
  CONSTRAINT "crm_opportunities_closure_coherent" CHECK (
    ("status" = 'OPEN') = ("closed_at" IS NULL)
    AND ("closed_at" IS NULL) = ("closed_by_user_id" IS NULL)
    AND ("status" = 'LOST') = ("lost_reason" IS NOT NULL)
    AND ("lost_reason" IS NULL OR length(btrim("lost_reason")) BETWEEN 1 AND 300)
  )
);

ALTER SEQUENCE "crm_opportunity_number_seq" OWNED BY "crm_opportunities"."opportunity_number";

CREATE UNIQUE INDEX "crm_opportunities_opportunity_number_key" ON "crm_opportunities" ("opportunity_number");
CREATE INDEX "crm_opportunities_status_stage_idx" ON "crm_opportunities" ("status", "stage_id", "stage_entered_at");
CREATE INDEX "crm_opportunities_customer_idx" ON "crm_opportunities" ("customer_id", "status");
CREATE INDEX "crm_opportunities_owner_status_idx" ON "crm_opportunities" ("owner_user_id", "status");

-- The status always equals the outcome of the current stage. A closed
-- opportunity (won or lost) is final; identity never changes and every update
-- advances the optimistic version by exactly one.
CREATE FUNCTION "guard_crm_opportunity_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  stage_outcome crm_pipeline_outcome;
BEGIN
  SELECT "outcome" INTO stage_outcome FROM "crm_pipeline_stages" WHERE "id" = NEW."stage_id";
  IF stage_outcome IS DISTINCT FROM NEW."status" THEN
    RAISE EXCEPTION 'crm opportunity status must match its stage outcome'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_opportunities_stage_coherent';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR NEW."opportunity_number" IS DISTINCT FROM OLD."opportunity_number"
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id"
       OR NEW."currency_code" IS DISTINCT FROM OLD."currency_code"
       OR NEW."created_by_user_id" IS DISTINCT FROM OLD."created_by_user_id"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'crm opportunity identity is immutable'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_opportunities_identity_immutable';
    END IF;
    IF OLD."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'closed crm opportunity is immutable'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_opportunities_closed_immutable';
    END IF;
    IF NEW."version" IS DISTINCT FROM OLD."version" + 1 THEN
      RAISE EXCEPTION 'crm opportunity version must advance by one'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_opportunities_version_advances';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_opportunities_write_guard"
BEFORE INSERT OR UPDATE ON "crm_opportunities"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_opportunity_write"();

CREATE TRIGGER "crm_opportunities_immutable_delete"
BEFORE DELETE ON "crm_opportunities"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

-- Append-only stage history. Each row must describe the stage the opportunity
-- holds at that moment, so history cannot drift from the board.
CREATE TABLE "crm_opportunity_stage_changes" (
  "id" UUID PRIMARY KEY,
  "opportunity_id" UUID NOT NULL REFERENCES "crm_opportunities"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "from_stage_id" UUID REFERENCES "crm_pipeline_stages"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "to_stage_id" UUID NOT NULL REFERENCES "crm_pipeline_stages"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actor_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "crm_opportunity_stage_changes_moves"
    CHECK ("from_stage_id" IS DISTINCT FROM "to_stage_id")
);

CREATE INDEX "crm_opportunity_stage_changes_opportunity_idx"
  ON "crm_opportunity_stage_changes" ("opportunity_id", "occurred_at");

CREATE FUNCTION "check_crm_stage_change_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_stage UUID;
BEGIN
  SELECT "stage_id" INTO current_stage FROM "crm_opportunities" WHERE "id" = NEW."opportunity_id";
  IF current_stage IS DISTINCT FROM NEW."to_stage_id" THEN
    RAISE EXCEPTION 'crm stage change must match the opportunity stage'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_opportunity_stage_changes_coherent';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_opportunity_stage_changes_insert_guard"
BEFORE INSERT ON "crm_opportunity_stage_changes"
FOR EACH ROW
EXECUTE FUNCTION "check_crm_stage_change_insert"();

CREATE TRIGGER "crm_opportunity_stage_changes_immutable"
BEFORE UPDATE OR DELETE ON "crm_opportunity_stage_changes"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

-- Append-only commercial timeline. A correction is a new note pointing at the
-- original; nothing is rewritten.
CREATE TABLE "crm_interactions" (
  "id" UUID PRIMARY KEY,
  "customer_id" UUID NOT NULL REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "opportunity_id" UUID REFERENCES "crm_opportunities"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "kind" "crm_interaction_kind" NOT NULL,
  "direction" "crm_interaction_direction" NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "summary" VARCHAR(2000) NOT NULL,
  "actor_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "recorded_via" "crm_record_channel" NOT NULL,
  "external_ref" VARCHAR(200),
  "corrects_interaction_id" UUID REFERENCES "crm_interactions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "crm_interactions_summary_present" CHECK (length(btrim("summary")) BETWEEN 1 AND 2000),
  CONSTRAINT "crm_interactions_note_internal" CHECK (("kind" = 'NOTE') = ("direction" = 'INTERNAL')),
  CONSTRAINT "crm_interactions_not_future"
    CHECK ("occurred_at" <= "created_at" + INTERVAL '5 minutes'),
  CONSTRAINT "crm_interactions_external_ref_present"
    CHECK ("external_ref" IS NULL OR length(btrim("external_ref")) BETWEEN 1 AND 200)
);

CREATE INDEX "crm_interactions_customer_time_idx" ON "crm_interactions" ("customer_id", "occurred_at" DESC);
CREATE INDEX "crm_interactions_opportunity_idx" ON "crm_interactions" ("opportunity_id");
CREATE UNIQUE INDEX "crm_interactions_external_ref_key"
  ON "crm_interactions" ("kind", "external_ref")
  WHERE "external_ref" IS NOT NULL;

CREATE FUNCTION "check_crm_interaction_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."opportunity_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "crm_opportunities"
    WHERE "id" = NEW."opportunity_id" AND "customer_id" = NEW."customer_id"
  ) THEN
    RAISE EXCEPTION 'crm interaction opportunity belongs to another customer'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_interactions_opportunity_coherent';
  END IF;
  IF NEW."corrects_interaction_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "crm_interactions"
    WHERE "id" = NEW."corrects_interaction_id" AND "customer_id" = NEW."customer_id"
  ) THEN
    RAISE EXCEPTION 'crm interaction correction belongs to another customer'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_interactions_correction_coherent';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_interactions_insert_guard"
BEFORE INSERT ON "crm_interactions"
FOR EACH ROW
EXECUTE FUNCTION "check_crm_interaction_insert"();

CREATE TRIGGER "crm_interactions_immutable"
BEFORE UPDATE OR DELETE ON "crm_interactions"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

CREATE TABLE "crm_follow_ups" (
  "id" UUID PRIMARY KEY,
  "customer_id" UUID NOT NULL REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "opportunity_id" UUID REFERENCES "crm_opportunities"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "assignee_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "title" VARCHAR(160) NOT NULL,
  "due_at" TIMESTAMPTZ(6) NOT NULL,
  "status" "crm_follow_up_status" NOT NULL DEFAULT 'PENDING',
  "outcome_note" VARCHAR(1000),
  "completed_at" TIMESTAMPTZ(6),
  "completed_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "crm_follow_ups_title_present" CHECK (length(btrim("title")) BETWEEN 1 AND 160),
  CONSTRAINT "crm_follow_ups_version_positive" CHECK ("version" >= 1),
  CONSTRAINT "crm_follow_ups_completion_coherent" CHECK (
    ("status" = 'PENDING') = ("completed_at" IS NULL)
    AND ("completed_at" IS NULL) = ("completed_by_user_id" IS NULL)
    AND ("outcome_note" IS NULL OR length(btrim("outcome_note")) BETWEEN 1 AND 1000)
  )
);

CREATE INDEX "crm_follow_ups_assignee_status_due_idx" ON "crm_follow_ups" ("assignee_user_id", "status", "due_at");
CREATE INDEX "crm_follow_ups_status_due_idx" ON "crm_follow_ups" ("status", "due_at");
CREATE INDEX "crm_follow_ups_customer_status_idx" ON "crm_follow_ups" ("customer_id", "status");
CREATE INDEX "crm_follow_ups_opportunity_status_idx" ON "crm_follow_ups" ("opportunity_id", "status");

-- A follow-up belongs to one customer (and optionally one of its
-- opportunities). Once done or cancelled it is final.
CREATE FUNCTION "guard_crm_follow_up_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."opportunity_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "crm_opportunities"
    WHERE "id" = NEW."opportunity_id" AND "customer_id" = NEW."customer_id"
  ) THEN
    RAISE EXCEPTION 'crm follow-up opportunity belongs to another customer'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_follow_ups_opportunity_coherent';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id"
       OR NEW."opportunity_id" IS DISTINCT FROM OLD."opportunity_id"
       OR NEW."created_by_user_id" IS DISTINCT FROM OLD."created_by_user_id"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'crm follow-up identity is immutable'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_follow_ups_identity_immutable';
    END IF;
    IF OLD."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'closed crm follow-up is immutable'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_follow_ups_closed_immutable';
    END IF;
    IF NEW."version" IS DISTINCT FROM OLD."version" + 1 THEN
      RAISE EXCEPTION 'crm follow-up version must advance by one'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_follow_ups_version_advances';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_follow_ups_write_guard"
BEFORE INSERT OR UPDATE ON "crm_follow_ups"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_follow_up_write"();

CREATE TRIGGER "crm_follow_ups_immutable_delete"
BEFORE DELETE ON "crm_follow_ups"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();
