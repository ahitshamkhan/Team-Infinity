-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "fund_id" UUID,
    "amount" DECIMAL(14,2),
    "due_at" TIMESTAMPTZ(6),
    "audience" VARCHAR(16) NOT NULL,
    "important" BOOLEAN NOT NULL DEFAULT true,
    "email_sent_at" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(24) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "link" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(6),
    "dedupe_key" VARCHAR(120),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "extension_requests" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "fund_id" UUID NOT NULL,
    "requested_date" DATE NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "extension_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notices_archived_at_due_at_idx" ON "notices"("archived_at", "due_at");
CREATE INDEX "notices_fund_id_idx" ON "notices"("fund_id");
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at" DESC);
CREATE INDEX "extension_requests_status_created_at_idx" ON "extension_requests"("status", "created_at");
CREATE INDEX "extension_requests_member_id_fund_id_idx" ON "extension_requests"("member_id", "fund_id");
CREATE INDEX "extension_requests_user_id_idx" ON "extension_requests"("user_id");
-- One pending request per member and fund (not tracked by Prisma).
CREATE UNIQUE INDEX "extension_requests_one_pending_key" ON "extension_requests"("member_id", "fund_id") WHERE "status" = 'pending';

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notices" ADD CONSTRAINT "notices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "extension_requests" ADD CONSTRAINT "extension_requests_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extension_requests" ADD CONSTRAINT "extension_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extension_requests" ADD CONSTRAINT "extension_requests_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extension_requests" ADD CONSTRAINT "extension_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity constraints (nullable columns are guarded with IS NOT NULL)
ALTER TABLE "notices"
  ADD CONSTRAINT "notices_title_check" CHECK (length(btrim("title")) BETWEEN 1 AND 120),
  ADD CONSTRAINT "notices_body_check" CHECK (length(btrim("body")) BETWEEN 1 AND 2000),
  ADD CONSTRAINT "notices_kind_check" CHECK ("kind" IN ('payment_due', 'purchase', 'general')),
  ADD CONSTRAINT "notices_audience_check" CHECK ("audience" IN ('everyone', 'fund_members')),
  ADD CONSTRAINT "notices_amount_check" CHECK ("amount" IS NULL OR "amount" > 0),
  ADD CONSTRAINT "notices_fund_audience_check" CHECK ("audience" = 'everyone' OR "fund_id" IS NOT NULL),
  ADD CONSTRAINT "notices_version_positive_check" CHECK ("version" >= 1);

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_type_check" CHECK ("type" IN ('notice', 'due_reminder', 'payment_recorded', 'extension_decision', 'extension_request')),
  ADD CONSTRAINT "notifications_title_check" CHECK (length(btrim("title")) >= 1);

ALTER TABLE "extension_requests"
  ADD CONSTRAINT "extension_requests_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled')),
  ADD CONSTRAINT "extension_requests_reason_check" CHECK (length(btrim("reason")) >= 5),
  ADD CONSTRAINT "extension_requests_decision_check" CHECK (
    ("status" IN ('approved', 'rejected') AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL)
    OR ("status" IN ('pending', 'cancelled') AND "decided_by" IS NULL AND "decided_at" IS NULL)
  ),
  ADD CONSTRAINT "extension_requests_version_positive_check" CHECK ("version" >= 1);

-- Grant runtime application role permissions (no DELETE: the app never deletes these rows)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "notices" TO cfp_app;
    GRANT SELECT, INSERT, UPDATE ON "notifications" TO cfp_app;
    GRANT SELECT, INSERT, UPDATE ON "extension_requests" TO cfp_app;
  END IF;
END
$$;
