-- Feedback and suggestions from members, with an administrator reply. Additive only.

-- CreateTable
CREATE TABLE "feedback" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" VARCHAR(12) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'new',
    "reply" VARCHAR(500),
    "replied_by" UUID,
    "replied_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "feedback_status_created_at_idx" ON "feedback"("status", "created_at");
CREATE INDEX "feedback_user_id_created_at_idx" ON "feedback"("user_id", "created_at");

-- AddForeignKey
-- "Remove member" keeps the users row (it only unlinks it), so RESTRICT never blocks a removal.
-- There is deliberately no foreign key to "members", whose rows can be deleted.
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_replied_by_fkey" FOREIGN KEY ("replied_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity constraints (nullable columns are guarded with IS NULL / IS NOT NULL)
ALTER TABLE "feedback"
  ADD CONSTRAINT "feedback_category_check" CHECK ("category" IN ('suggestion', 'problem', 'other')),
  ADD CONSTRAINT "feedback_status_check" CHECK ("status" IN ('new', 'reviewing', 'done')),
  ADD CONSTRAINT "feedback_message_check" CHECK (length(btrim("message")) BETWEEN 5 AND 1000),
  ADD CONSTRAINT "feedback_reply_check" CHECK (
    ("reply" IS NULL AND "replied_by" IS NULL AND "replied_at" IS NULL)
    OR ("reply" IS NOT NULL AND "replied_by" IS NOT NULL AND "replied_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "feedback_version_positive_check" CHECK ("version" >= 1);

-- Two new notification types. The five existing types are unchanged, so every current row stays valid.
ALTER TABLE "notifications"
  DROP CONSTRAINT "notifications_type_check",
  ADD CONSTRAINT "notifications_type_check" CHECK ("type" IN ('notice', 'due_reminder', 'payment_recorded', 'extension_decision', 'extension_request', 'feedback_new', 'feedback_reply'));

-- Grant runtime application role permissions (no DELETE: the app never deletes these rows)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "feedback" TO cfp_app;
  END IF;
END
$$;
