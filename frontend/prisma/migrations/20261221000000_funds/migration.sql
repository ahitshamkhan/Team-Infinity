-- CreateTable
CREATE TABLE "funds" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "per_person_amount" DECIMAL(14,2),
    "applies_to" VARCHAR(12) NOT NULL,
    "in_summary" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "due_at" TIMESTAMPTZ(6),
    "status" VARCHAR(8) NOT NULL DEFAULT 'open',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,

    CONSTRAINT "funds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fund_members" (
    "fund_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "fund_members_pkey" PRIMARY KEY ("fund_id","member_id")
);

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN "fund_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "funds_name_key" ON "funds"("name");
CREATE INDEX "funds_sort_order_name_idx" ON "funds"("sort_order", "name");
CREATE INDEX "fund_members_member_id_idx" ON "fund_members"("member_id");
CREATE INDEX "transactions_fund_id_idx" ON "transactions"("fund_id");

-- AddForeignKey
ALTER TABLE "funds" ADD CONSTRAINT "funds_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fund_members" ADD CONSTRAINT "fund_members_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fund_members" ADD CONSTRAINT "fund_members_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity constraints (nullable columns are guarded with IS NOT NULL)
ALTER TABLE "funds"
  ADD CONSTRAINT "funds_name_nonempty_check" CHECK (length(btrim("name")) BETWEEN 1 AND 80 AND "name" = btrim("name")),
  ADD CONSTRAINT "funds_per_person_amount_check" CHECK ("per_person_amount" IS NULL OR "per_person_amount" >= 0),
  ADD CONSTRAINT "funds_applies_to_check" CHECK ("applies_to" IN ('everyone', 'selected', 'none')),
  ADD CONSTRAINT "funds_status_check" CHECK ("status" IN ('open', 'closed')),
  ADD CONSTRAINT "funds_version_positive_check" CHECK ("version" >= 1);

-- Transaction immutability: fund_id joins the immutable fields.
CREATE OR REPLACE FUNCTION "enforce_transactions_immutability"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Financial transactions cannot be deleted (id=%)', OLD."id";
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" <> 'active' OR NEW."status" <> 'voided' THEN
      RAISE EXCEPTION 'Only a single active-to-voided transition is permitted on transactions (id=%)', OLD."id";
    END IF;

    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR NEW."kind" IS DISTINCT FROM OLD."kind"
       OR NEW."amount" IS DISTINCT FROM OLD."amount"
       OR NEW."business_date" IS DISTINCT FROM OLD."business_date"
       OR NEW."member_id" IS DISTINCT FROM OLD."member_id"
       OR NEW."group_id" IS DISTINCT FROM OLD."group_id"
       OR NEW."fund_id" IS DISTINCT FROM OLD."fund_id"
       OR NEW."expense_category" IS DISTINCT FROM OLD."expense_category"
       OR NEW."title" IS DISTINCT FROM OLD."title"
       OR NEW."description" IS DISTINCT FROM OLD."description"
       OR NEW."member_name_snapshot" IS DISTINCT FROM OLD."member_name_snapshot"
       OR NEW."group_code_snapshot" IS DISTINCT FROM OLD."group_code_snapshot"
       OR NEW."group_name_snapshot" IS DISTINCT FROM OLD."group_name_snapshot"
       OR NEW."recorded_by" IS DISTINCT FROM OLD."recorded_by"
       OR NEW."recorded_by_name_snapshot" IS DISTINCT FROM OLD."recorded_by_name_snapshot"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
       OR NEW."replaces_id" IS DISTINCT FROM OLD."replaces_id" THEN
      RAISE EXCEPTION 'Historical transaction fields are immutable and cannot be modified (id=%)', OLD."id";
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- Grant runtime application role permissions
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "funds" TO cfp_app;
    GRANT SELECT, INSERT, DELETE ON "fund_members" TO cfp_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_provisioning') THEN
    GRANT SELECT ON "funds" TO cfp_provisioning;
    GRANT SELECT ON "fund_members" TO cfp_provisioning;
  END IF;
END
$$;
