-- Roles: group admin scope, team leads, and feedback hidden by its sender. Additive only.
-- No authorized_admins row is inserted, changed or deleted here.

-- AlterTable
ALTER TABLE "groups"
  ADD COLUMN "admin_slot" SMALLINT,
  ADD COLUMN "team_lead_member_id" UUID;
ALTER TABLE "feedback" ADD COLUMN "sender_hidden_at" TIMESTAMPTZ(6);

-- Which group admin (authorized_admins slot 2 or 3) looks after each group:
-- the first five groups by code belong to slot 2, the rest to slot 3.
UPDATE "groups" AS g
SET "admin_slot" = CASE WHEN o."position" <= 5 THEN 2 ELSE 3 END
FROM (
  SELECT "id", row_number() OVER (ORDER BY length("code"), "code") AS "position"
  FROM "groups"
) AS o
WHERE o."id" = g."id";

ALTER TABLE "groups"
  ADD CONSTRAINT "groups_admin_slot_check" CHECK ("admin_slot" IS NULL OR "admin_slot" IN (2, 3));

-- CreateIndex
CREATE UNIQUE INDEX "groups_team_lead_member_id_key" ON "groups"("team_lead_member_id");

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_team_lead_member_id_fkey" FOREIGN KEY ("team_lead_member_id") REFERENCES "members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One new notification type. The seven existing types are unchanged, so every current row stays valid.
ALTER TABLE "notifications"
  DROP CONSTRAINT "notifications_type_check",
  ADD CONSTRAINT "notifications_type_check" CHECK ("type" IN ('notice', 'due_reminder', 'payment_recorded', 'extension_decision', 'extension_request', 'feedback_new', 'feedback_reply', 'role_update'));

-- Grant runtime application role permissions. The app only ever writes slots 2 and 3.
-- feedback already has a table-wide UPDATE grant, which covers sender_hidden_at.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cfp_app') THEN
    GRANT INSERT, UPDATE, DELETE ON "authorized_admins" TO cfp_app;
    GRANT UPDATE ("team_lead_member_id", "version") ON "groups" TO cfp_app;
  END IF;
END
$$;
