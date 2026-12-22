-- ADR-027 CRM-3: sale links, product interests and waitlist.
-- Additive only: no existing table, column, trigger or row is changed.

CREATE TYPE "crm_sale_link_source" AS ENUM ('SALE_CREATION', 'MANUAL');

CREATE TYPE "crm_interest_kind" AS ENUM ('INTEREST', 'WAITLIST');

CREATE TYPE "crm_interest_status" AS ENUM ('ACTIVE', 'NOTIFIED', 'FULFILLED', 'CANCELLED');

-- One row, written once by the audited activation command. Before it exists no
-- sale can be linked; afterwards its instant never moves, so a sale created
-- before activation can never become linkable (owner decision of 2026-12-17).
CREATE TABLE "crm_settings" (
  "id" SMALLINT PRIMARY KEY,
  "sale_link_from" TIMESTAMPTZ(6) NOT NULL,
  "activated_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "crm_settings_single_row" CHECK ("id" = 1)
);

CREATE TRIGGER "crm_settings_immutable"
BEFORE UPDATE OR DELETE ON "crm_settings"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

CREATE TABLE "crm_sale_links" (
  "id" UUID PRIMARY KEY,
  "sale_id" UUID NOT NULL REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "customer_id" UUID NOT NULL REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "opportunity_id" UUID REFERENCES "crm_opportunities"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "linked_via" "crm_sale_link_source" NOT NULL,
  "note" VARCHAR(300),
  "linked_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "linked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMPTZ(6),
  "revoked_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "revoke_reason" VARCHAR(300),
  CONSTRAINT "crm_sale_links_note_present"
    CHECK ("note" IS NULL OR length(btrim("note")) BETWEEN 1 AND 300),
  CONSTRAINT "crm_sale_links_manual_note"
    CHECK ("linked_via" <> 'MANUAL' OR "note" IS NOT NULL),
  CONSTRAINT "crm_sale_links_revocation_coherent" CHECK (
    ("revoked_at" IS NULL) = ("revoked_by_user_id" IS NULL)
    AND ("revoked_at" IS NULL) = ("revoke_reason" IS NULL)
    AND ("revoke_reason" IS NULL OR length(btrim("revoke_reason")) BETWEEN 1 AND 300)
  )
);

CREATE UNIQUE INDEX "crm_sale_links_active_sale_key"
  ON "crm_sale_links" ("sale_id")
  WHERE "revoked_at" IS NULL;
CREATE INDEX "crm_sale_links_customer_idx" ON "crm_sale_links" ("customer_id", "revoked_at");
CREATE INDEX "crm_sale_links_sale_idx" ON "crm_sale_links" ("sale_id");

-- Only an operational sale created at or after activation can be linked, and
-- an opportunity must belong to the same customer.
CREATE FUNCTION "check_crm_sale_link_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  link_from TIMESTAMPTZ;
  sale_origin_value "sale_origin";
  sale_created TIMESTAMPTZ;
BEGIN
  SELECT "sale_link_from" INTO link_from FROM "crm_settings" WHERE "id" = 1;
  SELECT "origin", "created_at" INTO sale_origin_value, sale_created
    FROM "sales" WHERE "id" = NEW."sale_id";
  IF link_from IS NULL
     OR sale_origin_value IS DISTINCT FROM 'OPERATIONAL'
     OR sale_created < link_from THEN
    RAISE EXCEPTION 'only operational sales created after CRM activation can be linked'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_sale_links_sale_eligible';
  END IF;
  IF NEW."opportunity_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "crm_opportunities"
    WHERE "id" = NEW."opportunity_id" AND "customer_id" = NEW."customer_id"
  ) THEN
    RAISE EXCEPTION 'crm sale link opportunity belongs to another customer'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_sale_links_opportunity_coherent';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_sale_links_insert_guard"
BEFORE INSERT ON "crm_sale_links"
FOR EACH ROW
EXECUTE FUNCTION "check_crm_sale_link_insert"();

-- A link is never rewritten; it can only be revoked, once.
CREATE FUNCTION "guard_crm_sale_link_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."sale_id" IS DISTINCT FROM OLD."sale_id"
     OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id"
     OR NEW."opportunity_id" IS DISTINCT FROM OLD."opportunity_id"
     OR NEW."linked_via" IS DISTINCT FROM OLD."linked_via"
     OR NEW."note" IS DISTINCT FROM OLD."note"
     OR NEW."linked_by_user_id" IS DISTINCT FROM OLD."linked_by_user_id"
     OR NEW."linked_at" IS DISTINCT FROM OLD."linked_at"
     OR OLD."revoked_at" IS NOT NULL THEN
    RAISE EXCEPTION 'crm sale link is immutable except for one revocation'
      USING ERRCODE = '55000', CONSTRAINT = 'crm_sale_links_immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_sale_links_write_guard"
BEFORE UPDATE ON "crm_sale_links"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_sale_link_write"();

CREATE TRIGGER "crm_sale_links_immutable_delete"
BEFORE DELETE ON "crm_sale_links"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();

-- Interest in a product, or a place in its waitlist. It never reserves or
-- moves stock; availability is computed when read.
CREATE TABLE "crm_product_interests" (
  "id" UUID PRIMARY KEY,
  "customer_id" UUID NOT NULL REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "opportunity_id" UUID REFERENCES "crm_opportunities"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "kind" "crm_interest_kind" NOT NULL,
  "status" "crm_interest_status" NOT NULL DEFAULT 'ACTIVE',
  "quantity" DECIMAL(18,4),
  "variant_note" VARCHAR(160),
  "notified_at" TIMESTAMPTZ(6),
  "notified_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "closed_at" TIMESTAMPTZ(6),
  "closed_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "crm_product_interests_quantity_positive"
    CHECK ("quantity" IS NULL OR "quantity" > 0),
  CONSTRAINT "crm_product_interests_variant_present"
    CHECK ("variant_note" IS NULL OR length(btrim("variant_note")) BETWEEN 1 AND 160),
  CONSTRAINT "crm_product_interests_version_positive" CHECK ("version" >= 1),
  CONSTRAINT "crm_product_interests_notified_coherent" CHECK (
    ("notified_at" IS NULL) = ("notified_by_user_id" IS NULL)
    AND ("status" <> 'NOTIFIED' OR "notified_at" IS NOT NULL)
  ),
  CONSTRAINT "crm_product_interests_closure_coherent" CHECK (
    ("status" IN ('FULFILLED', 'CANCELLED')) = ("closed_at" IS NOT NULL)
    AND ("closed_at" IS NULL) = ("closed_by_user_id" IS NULL)
  )
);

CREATE INDEX "crm_product_interests_waitlist_idx"
  ON "crm_product_interests" ("product_id", "kind", "status", "created_at");
CREATE INDEX "crm_product_interests_customer_idx"
  ON "crm_product_interests" ("customer_id", "status");

-- Identity never changes, a closed entry is final, an opportunity must belong
-- to the same customer and every update advances the version by one.
CREATE FUNCTION "guard_crm_product_interest_write"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."opportunity_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "crm_opportunities"
    WHERE "id" = NEW."opportunity_id" AND "customer_id" = NEW."customer_id"
  ) THEN
    RAISE EXCEPTION 'crm interest opportunity belongs to another customer'
      USING ERRCODE = '23514', CONSTRAINT = 'crm_product_interests_opportunity_coherent';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR NEW."customer_id" IS DISTINCT FROM OLD."customer_id"
       OR NEW."product_id" IS DISTINCT FROM OLD."product_id"
       OR NEW."opportunity_id" IS DISTINCT FROM OLD."opportunity_id"
       OR NEW."kind" IS DISTINCT FROM OLD."kind"
       OR NEW."created_by_user_id" IS DISTINCT FROM OLD."created_by_user_id"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'crm interest identity is immutable'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_product_interests_identity_immutable';
    END IF;
    IF OLD."status" IN ('FULFILLED', 'CANCELLED') THEN
      RAISE EXCEPTION 'closed crm interest is immutable'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_product_interests_closed_immutable';
    END IF;
    IF NEW."version" IS DISTINCT FROM OLD."version" + 1 THEN
      RAISE EXCEPTION 'crm interest version must advance by one'
        USING ERRCODE = '55000', CONSTRAINT = 'crm_product_interests_version_advances';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "crm_product_interests_write_guard"
BEFORE INSERT OR UPDATE ON "crm_product_interests"
FOR EACH ROW
EXECUTE FUNCTION "guard_crm_product_interest_write"();

CREATE TRIGGER "crm_product_interests_immutable_delete"
BEFORE DELETE ON "crm_product_interests"
FOR EACH ROW
EXECUTE FUNCTION "prevent_immutable_row_change"();
