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
