-- ADR-027 CRM-4: saved customer segments.
-- Additive only: no existing table, column, trigger or row is changed.

-- A named, team-wide set of allowlisted filters. Members are computed on every
-- read, so a segment never stores who belongs to it. The application
-- validates `filters` against a closed list before it is saved or evaluated.
CREATE TABLE "crm_segments" (
  "id" UUID PRIMARY KEY,
  "name" VARCHAR(80) NOT NULL,
  "description" VARCHAR(300),
  "filters" JSONB NOT NULL,
  "filter_version" SMALLINT NOT NULL DEFAULT 1,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "archived_at" TIMESTAMPTZ(6),
  "archived_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "crm_segments_name_present" CHECK (length(btrim("name")) BETWEEN 1 AND 80),
  CONSTRAINT "crm_segments_description_present"
    CHECK ("description" IS NULL OR length(btrim("description")) BETWEEN 1 AND 300),
  CONSTRAINT "crm_segments_filters_object" CHECK (jsonb_typeof("filters") = 'object'),
  CONSTRAINT "crm_segments_filter_version_known" CHECK ("filter_version" = 1),
  CONSTRAINT "crm_segments_version_positive" CHECK ("version" >= 1),
  CONSTRAINT "crm_segments_archive_coherent"
    CHECK (("archived_at" IS NULL) = ("archived_by_user_id" IS NULL))
);

CREATE UNIQUE INDEX "crm_segments_active_name_key"
  ON "crm_segments" (lower("name"))
  WHERE "archived_at" IS NULL;
CREATE INDEX "crm_segments_archived_name_idx" ON "crm_segments" ("archived_at", "name");

-- Identity never changes, an archived segment is final and every update
-- advances the version by one.
CREATE FUNCTION "guard_crm_segment_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."created_by_user_id" IS DISTINCT FROM OLD."created_by_user_id"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'crm segment identity is immutable'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_segments_identity_immutable';
  END IF;
  IF OLD."archived_at" IS NOT NULL THEN
    RAISE EXCEPTION 'archived crm segment is immutable'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_segments_archived_immutable';
  END IF;
  IF NEW."version" IS DISTINCT FROM OLD."version" + 1 THEN
    RAISE EXCEPTION 'crm segment version must advance by one'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_segments_version_advances';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_segments_write_guard"
BEFORE UPDATE ON "crm_segments"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_segment_write"();

CREATE TRIGGER "crm_segments_immutable_delete"
BEFORE DELETE ON "crm_segments"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();
