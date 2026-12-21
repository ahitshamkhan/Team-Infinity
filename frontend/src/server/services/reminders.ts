import "server-only";
import { timingSafeEqual } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { displayNoticeDue, itemLines } from "../../lib/notice-format";
import { mutate } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { sendNoticeEmails } from "./mail";
import { noticeRecipients } from "./notices";
import { loadFundTable } from "./funds";
import { karachiDate } from "./notice-rules";
import {
  dueStage,
  purchaseStage,
  reminderKey,
  stageTitle,
  type DueStage,
} from "./reminder-rules";
import type { NewNotification } from "./notifications";

export const MAX_REMINDER_EMAILS = 25;

/** Bearer check for the cron route. A missing or short secret denies everything. */
export function assertCronAuthorized(header: string | null) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const ok =
    secret.length >= 32 &&
    Buffer.byteLength(given) === Buffer.byteLength(secret) &&
    timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) throw AppError.unauthorized();
}

interface Mail {
  to: string;
  subject: string;
  text: string;
}
const bodyFor = (stage: DueStage, owed: string, due: Date) =>
  `You still owe PKR ${owed}. ${stage === "d+1" ? "It was due" : "Due"}: ${displayNoticeDue(due.toISOString())}.`;

/** Runs the daily reminders. Notifications are deduplicated by key; emails follow only new, opted-in ones. */
export async function runReminders(now = new Date()) {
  const today = karachiDate(now);
  const mails: Mail[] = [];
  const planned: (NewNotification & { mail?: Mail })[] = [];

  const notified = await mutate(async (tx) => {
    const [table, funds, notices, users] = await Promise.all([
      loadFundTable(tx),
      tx.fund.findMany({
        where: { status: "open", dueAt: { not: null } },
        select: { id: true, name: true, dueAt: true },
      }),
      tx.notice.findMany({
        where: { archivedAt: null },
        select: {
          id: true,
          title: true,
          items: true,
          audience: true,
          fundId: true,
          purchaseAt: true,
          perPersonAmount: true,
          emailSentAt: true,
        },
      }),
      tx.user.findMany({
        where: { status: "approved", memberId: { not: null } },
        select: {
          id: true,
          memberId: true,
          emailNormalized: true,
          emailVerifiedAt: true,
        },
      }),
    ]);
    const userOf = new Map(users.map((u) => [u.memberId as string, u]));
    const byFund = new Map<string, typeof notices>();
    for (const n of notices)
      if (n.fundId) byFund.set(n.fundId, [...(byFund.get(n.fundId) ?? []), n]);
    const archivedOnly = new Set(
      (
        await tx.notice.groupBy({
          by: ["fundId"],
          where: { fundId: { not: null } },
          _count: { _all: true },
        })
      )
        .filter((g) => g.fundId && !byFund.has(g.fundId))
        .map((g) => g.fundId as string),
    );

    for (const f of funds) {
      if (archivedOnly.has(f.id)) continue;
      const emailOn = (byFund.get(f.id) ?? []).some((n) => n.emailSentAt);
      for (const p of table.people) {
        const owed = p.owed[f.id];
        const user = userOf.get(p.member_id);
        const effective = p.effective_due_at[f.id];
        if (!user || !effective || !owed || new Prisma.Decimal(owed).lte(0))
          continue;
        const dueAt = new Date(effective);
        const day = karachiDate(dueAt);
        const stage = dueStage(day, today);
        if (!stage) continue;
        const title = stageTitle(stage, f.name);
        const body = bodyFor(stage, owed, dueAt);
        planned.push({
          userId: user.id,
          type: "due_reminder",
          title,
          body,
          link: "/overview",
          dedupeKey: reminderKey("fund", f.id, p.member_id, day, stage),
          mail:
            emailOn && user.emailVerifiedAt
              ? {
                  to: user.emailNormalized,
                  subject: title,
                  text: `${title}\n\n${body}`,
                }
              : undefined,
        });
      }
    }

    for (const n of notices) {
      if (!n.purchaseAt) continue;
      const day = karachiDate(n.purchaseAt);
      if (!purchaseStage(day, today)) continue;
      const list = itemLines(n.items);
      const title = `Purchase tomorrow: ${n.title}`;
      const body = [
        `Planned for ${displayNoticeDue(n.purchaseAt.toISOString())}.`,
        list.length
          ? `Items: ${list.slice(0, 3).join(", ")}${list.length > 3 ? ` +${list.length - 3} more` : ""}.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      for (const u of await noticeRecipients(tx, n))
        planned.push({
          userId: u.id,
          type: "due_reminder",
          title,
          body,
          link: "/overview",
          dedupeKey: reminderKey("purchase", n.id, u.id, day, "d-1"),
          mail:
            n.emailSentAt && u.emailVerifiedAt
              ? {
                  to: u.emailNormalized,
                  subject: title,
                  text: `${title}\n\n${body}`,
                }
              : undefined,
        });
    }

    const keys = planned.map((r) => r.dedupeKey as string);
    const seen = new Set(
      (
        await tx.notification.findMany({
          where: { dedupeKey: { in: keys } },
          select: { dedupeKey: true },
        })
      ).map((r) => r.dedupeKey),
    );
    const fresh = planned.filter((r) => !seen.has(r.dedupeKey as string));
    if (fresh.length)
      await tx.notification.createMany({
        skipDuplicates: true,
        data: fresh.map((r) => ({
          id: crypto.randomUUID(),
          userId: r.userId,
          type: r.type,
          title: r.title.slice(0, 160),
          body: r.body.slice(0, 500),
          link: r.link ?? null,
          dedupeKey: r.dedupeKey,
        })),
      });
    for (const r of fresh) if (r.mail) mails.push(r.mail);
    return fresh.length;
  });

  // Email after commit, at most 25 a run; identical messages share one connection.
  const batch = mails.slice(0, MAX_REMINDER_EMAILS);
  const groups = new Map<
    string,
    { subject: string; text: string; to: string[] }
  >();
  for (const m of batch) {
    const k = `${m.subject}\n${m.text}`;
    const g = groups.get(k) ?? { subject: m.subject, text: m.text, to: [] };
    g.to.push(m.to);
    groups.set(k, g);
  }
  let sent = 0;
  let failed = 0;
  for (const g of groups.values()) {
    try {
      const r = await sendNoticeEmails(g.to, g.subject, g.text);
      sent += r.sent;
      failed += r.failed;
    } catch {
      failed += g.to.length;
      console.error("reminder email delivery failed");
    }
  }
  return {
    date: today,
    notifications: notified,
    emails: { sent, failed, skipped: mails.length - batch.length },
  };
}
