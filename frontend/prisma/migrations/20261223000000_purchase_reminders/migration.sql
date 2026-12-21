-- Purchase and payment reminders: extra notice columns, group audiences.

ALTER TABLE "notices"
  ADD COLUMN "purchase_at" TIMESTAMPTZ(6),
  ADD COLUMN "items" VARCHAR(2000),
  ADD COLUMN "total_cost" DECIMAL(14,2),
  ADD COLUMN "per_person_amount" DECIMAL(14,2);

CREATE TABLE "notice_groups" (
    "notice_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,

    CONSTRAINT "notice_groups_pkey" PRIMARY KEY ("notice_id", "group_id")
);
CREATE INDEX "notice_groups_group_id_idx" ON "notice_groups"("group_id");
CREATE INDEX "notices_archived_at_purchase_at_idx" ON "notices"("archived_at", "purchase_at");

ALTER TABLE "notice_groups" ADD CONSTRAINT "notice_groups_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notice_groups" ADD CONSTRAINT "notice_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Audience 'groups' is new. 'fund_members' still needs a fund; 'groups' needs no fund (a fund is optional).
ALTER TABLE "notices"
  DROP CONSTRAINT "notices_audience_check",
  DROP CONSTRAINT "notices_fund_audience_check";
ALTER TABLE "notices"
  ADD CONSTRAINT "notices_audience_check" CHECK ("audience" IN ('everyone', 'groups', 'fund_members')),
  ADD CONSTRAINT "notices_fund_audience_check" CHECK ("audience" <> 'fund_members' OR "fund_id" IS NOT NULL),
  ADD CONSTRAINT "notices_items_check" CHECK ("items" IS NULL OR length(btrim("items")) BETWEEN 1 AND 2000),
  ADD CONSTRAINT "notices_total_cost_check" CHECK ("total_cost" IS NULL OR "total_cost" > 0),
  ADD CONSTRAINT "notices_per_person_amount_check" CHECK ("per_person_amount" IS NULL OR "per_person_amount" > 0);

-- A 'groups' notice must list at least one group. Checked at commit so the app can replace the list
-- (delete, then insert) inside one transaction.
CREATE FUNCTION "notice_groups_required"() RETURNS trigger AS $$
DECLARE
  target UUID;
BEGIN
  IF TG_TABLE_NAME = 'notice_groups' THEN
    target := OLD.notice_id;
  ELSE
    target := NEW.id;
  END IF;
  IF EXISTS (SELECT 1 FROM "notices" WHERE "id" = target AND "audience" = 'groups')
     AND NOT EXISTS (SELECT 1 FROM "notice_groups" WHERE "notice_id" = target) THEN
    RAISE EXCEPTION 'A notice for groups needs at least one group' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "notices_groups_required" AFTER INSERT OR UPDATE OF "audience" ON "notices"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "notice_groups_required"();
CREATE CONSTRAINT TRIGGER "notice_groups_not_empty" AFTER DELETE ON "notice_groups"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "notice_groups_required"();

-- The notices grant already covers the new columns. notice_groups may be deleted from, so the app can replace a list.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "notice_groups" TO cfp_app;
  END IF;
END
$$;
