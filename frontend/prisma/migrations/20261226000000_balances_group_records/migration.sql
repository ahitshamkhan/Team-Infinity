-- Member balances and private group records. Additive only: no existing row, column or
-- trigger on "transactions" changes.

-- ======================================================
-- PART A: how each expense is divided and who paid with their own money
-- ======================================================

CREATE TABLE "expense_splits" (
    "transaction_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "divisor" INTEGER NOT NULL,

    CONSTRAINT "expense_splits_pkey" PRIMARY KEY ("transaction_id")
);

CREATE TABLE "expense_split_members" (
    "transaction_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "seat" INTEGER NOT NULL,

    CONSTRAINT "expense_split_members_pkey" PRIMARY KEY ("transaction_id", "member_id")
);

CREATE TABLE "expense_payers" (
    "transaction_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "expense_payers_pkey" PRIMARY KEY ("transaction_id", "member_id")
);

CREATE UNIQUE INDEX "expense_split_members_transaction_id_seat_key" ON "expense_split_members"("transaction_id", "seat");
CREATE INDEX "expense_split_members_member_id_idx" ON "expense_split_members"("member_id");
CREATE INDEX "expense_payers_member_id_idx" ON "expense_payers"("member_id");

ALTER TABLE "expense_splits" ADD CONSTRAINT "expense_splits_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "expense_split_members" ADD CONSTRAINT "expense_split_members_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "expense_splits"("transaction_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "expense_split_members" ADD CONSTRAINT "expense_split_members_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expense_payers" ADD CONSTRAINT "expense_payers_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "expense_payers" ADD CONSTRAINT "expense_payers_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "expense_splits"
  ADD CONSTRAINT "expense_splits_kind_check" CHECK ("kind" IN ('everyone', 'group', 'members')),
  ADD CONSTRAINT "expense_splits_divisor_check" CHECK ("divisor" >= 1);
ALTER TABLE "expense_split_members"
  ADD CONSTRAINT "expense_split_members_seat_check" CHECK ("seat" >= 0);
ALTER TABLE "expense_payers"
  ADD CONSTRAINT "expense_payers_amount_check" CHECK ("amount" > 0);

-- These rows are financial history, like the transaction they belong to.
CREATE FUNCTION "forbid_expense_money_change"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Rows of % cannot be changed or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER "expense_splits_immutability_trg"
  BEFORE UPDATE OR DELETE ON "expense_splits"
  FOR EACH ROW EXECUTE FUNCTION "forbid_expense_money_change"();
CREATE TRIGGER "expense_split_members_immutability_trg"
  BEFORE UPDATE OR DELETE ON "expense_split_members"
  FOR EACH ROW EXECUTE FUNCTION "forbid_expense_money_change"();
CREATE TRIGGER "expense_payers_immutability_trg"
  BEFORE UPDATE OR DELETE ON "expense_payers"
  FOR EACH ROW EXECUTE FUNCTION "forbid_expense_money_change"();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT ON "expense_splits" TO cfp_app;
    GRANT SELECT, INSERT ON "expense_split_members" TO cfp_app;
    GRANT SELECT, INSERT ON "expense_payers" TO cfp_app;
  END IF;
END
$$;

-- ======================================================
-- PART B: private group records. Separate from "transactions" and the team fund.
-- ======================================================

CREATE TABLE "group_records" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "member_id" UUID,
    "title" VARCHAR(160) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "business_date" DATE NOT NULL,
    "note" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" VARCHAR(10) NOT NULL,
    "created_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "replaces_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "group_record_payers" (
    "record_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "group_record_payers_pkey" PRIMARY KEY ("record_id", "member_id")
);

CREATE TABLE "group_record_shares" (
    "record_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "seat" INTEGER NOT NULL,

    CONSTRAINT "group_record_shares_pkey" PRIMARY KEY ("record_id", "member_id")
);

CREATE INDEX "group_records_group_id_status_created_at_idx" ON "group_records"("group_id", "status", "created_at");
CREATE INDEX "group_records_status_created_at_idx" ON "group_records"("status", "created_at");
CREATE INDEX "group_records_replaces_id_idx" ON "group_records"("replaces_id");
CREATE INDEX "group_records_member_id_idx" ON "group_records"("member_id");
-- One waiting change per record (not tracked by Prisma).
CREATE UNIQUE INDEX "group_records_one_pending_change_key" ON "group_records"("replaces_id") WHERE "status" = 'pending';
CREATE UNIQUE INDEX "group_record_shares_record_id_seat_key" ON "group_record_shares"("record_id", "seat");
CREATE INDEX "group_record_payers_member_id_idx" ON "group_record_payers"("member_id");
CREATE INDEX "group_record_shares_member_id_idx" ON "group_record_shares"("member_id");

ALTER TABLE "group_records" ADD CONSTRAINT "group_records_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_records" ADD CONSTRAINT "group_records_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_records" ADD CONSTRAINT "group_records_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_records" ADD CONSTRAINT "group_records_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_records" ADD CONSTRAINT "group_records_replaces_id_fkey" FOREIGN KEY ("replaces_id") REFERENCES "group_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_record_payers" ADD CONSTRAINT "group_record_payers_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "group_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_record_payers" ADD CONSTRAINT "group_record_payers_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_record_shares" ADD CONSTRAINT "group_record_shares_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "group_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_record_shares" ADD CONSTRAINT "group_record_shares_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity constraints (nullable columns are guarded with IS NULL / IS NOT NULL)
ALTER TABLE "group_records"
  ADD CONSTRAINT "group_records_kind_check" CHECK ("kind" IN ('deposit', 'purchase')),
  ADD CONSTRAINT "group_records_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled', 'replaced', 'voided')),
  ADD CONSTRAINT "group_records_member_check" CHECK (("kind" = 'deposit') = ("member_id" IS NOT NULL)),
  ADD CONSTRAINT "group_records_title_check" CHECK (length(btrim("title")) BETWEEN 1 AND 160),
  ADD CONSTRAINT "group_records_amount_check" CHECK ("amount" > 0),
  ADD CONSTRAINT "group_records_decision_check" CHECK (
    ("status" IN ('pending', 'cancelled') AND "decided_by" IS NULL AND "decided_at" IS NULL)
    OR ("status" IN ('approved', 'rejected', 'replaced', 'voided') AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "group_records_self_approval_check" CHECK ("decided_by" IS NULL OR "decided_by" <> "created_by"),
  ADD CONSTRAINT "group_records_reason_check" CHECK (
    "status" NOT IN ('rejected', 'voided') OR ("decision_note" IS NOT NULL AND length(btrim("decision_note")) >= 5)
  ),
  ADD CONSTRAINT "group_records_replaces_check" CHECK ("replaces_id" IS NULL OR "replaces_id" <> "id"),
  ADD CONSTRAINT "group_records_version_positive_check" CHECK ("version" >= 1);
ALTER TABLE "group_record_payers"
  ADD CONSTRAINT "group_record_payers_amount_check" CHECK ("amount" > 0);
ALTER TABLE "group_record_shares"
  ADD CONSTRAINT "group_record_shares_seat_check" CHECK ("seat" >= 0);

-- One new notification type. The eight existing types are unchanged, so every current row stays valid.
ALTER TABLE "notifications"
  DROP CONSTRAINT "notifications_type_check",
  ADD CONSTRAINT "notifications_type_check" CHECK ("type" IN ('notice', 'due_reminder', 'payment_recorded', 'extension_decision', 'extension_request', 'feedback_new', 'feedback_reply', 'role_update', 'group_record'));

-- Records are never deleted. Payers and shares are rewritten while a record is edited.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "group_records" TO cfp_app;
    GRANT SELECT, INSERT, DELETE ON "group_record_payers" TO cfp_app;
    GRANT SELECT, INSERT, DELETE ON "group_record_shares" TO cfp_app;
  END IF;
END
$$;
