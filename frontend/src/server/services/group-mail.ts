import "server-only";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import type { RecordEvent } from "./group-records";
import { sendNoticeEmails, type NoticeMailer } from "./mail";
import { notify } from "./notifications";

/** Runs after the record is saved. Neither function throws, and no amounts are sent. */

type Db = ReturnType<typeof getPrisma>;

/** The group admin of the group, or the super admin when that person may not decide. */
async function approverOf(db: Db, event: RecordEvent) {
  const group = await db.group.findUnique({ where: { id: event.groupId } });
  if (!group) return null;
  const holder = async (slot: number) => {
    const row = await db.authorizedAdmin.findUnique({ where: { slot } });
    if (!row) return null;
    const user = await db.user.findFirst({
      where: {
        emailNormalized: row.emailNormalized,
        memberId: row.memberId,
        status: "approved",
      },
      select: { id: true, emailNormalized: true },
    });
    return user && { ...user, memberId: row.memberId };
  };
  let approver = group.adminSlot ? await holder(group.adminSlot) : null;
  if (
    !approver ||
    approver.id === event.createdBy ||
    approver.memberId === group.teamLeadMemberId
  )
    approver = await holder(1);
  return approver && approver.id !== event.createdBy
    ? { approver, group }
    : null;
}

export async function announceWaiting(
  event: RecordEvent,
  db: Db = getPrisma(),
  mailer: NoticeMailer = sendNoticeEmails,
  origin = getEnv().PUBLIC_ORIGIN,
) {
  try {
    const found = await approverOf(db, event);
    if (!found) return;
    const { approver, group } = found;
    await notify(db, [
      {
        userId: approver.id,
        type: "group_record",
        title: "Group record waiting",
        body: `A record of ${group.name} is waiting for your decision.`,
        link: "/group-approvals",
        dedupeKey: `group-record:${event.id}:${event.version}:waiting`,
      },
    ]);
    await mailer(
      [approver.emailNormalized],
      "Group record waiting",
      `A record of ${group.name} is waiting for your decision.\n\nReview it: ${origin}/group-approvals`,
    );
  } catch {
    console.error("mail send failed: group record UNKNOWN");
  }
}

/** Tells the team lead about an approval, rejection or void. */
export async function announceDecision(
  event: RecordEvent,
  db: Db = getPrisma(),
) {
  try {
    const group = await db.group.findUnique({ where: { id: event.groupId } });
    if (!group?.teamLeadMemberId) return;
    const lead = await db.user.findFirst({
      where: { memberId: group.teamLeadMemberId, status: "approved" },
      select: { id: true },
    });
    if (!lead) return;
    await notify(db, [
      {
        userId: lead.id,
        type: "group_record",
        title: `Group record ${event.status}`,
        body: `A record of ${group.name} was ${event.status}.`,
        link: `/groups/${group.id}`,
        dedupeKey: `group-record:${event.id}:${event.version}:decided`,
      },
    ]);
  } catch {
    console.error("notification failed: group record UNKNOWN");
  }
}
