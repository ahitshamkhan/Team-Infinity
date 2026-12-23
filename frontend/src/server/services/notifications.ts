import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Notification } from "../../generated/prisma/client";
import { getPrisma } from "../db/prisma";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { authority } from "./identity";
import { checkRateLimit, RATE_LIMITS } from "../auth/rate-limit";
import { pageSchema } from "../http";

export const notificationQuerySchema = pageSchema
  .extend({ unread: z.enum(["0", "1"]).optional() })
  .strict();

export type NotificationType =
  | "notice"
  | "due_reminder"
  | "payment_recorded"
  | "extension_decision"
  | "extension_request"
  | "feedback_new"
  | "feedback_reply"
  | "role_update"
  | "group_record";
export interface NewNotification {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string | null;
  dedupeKey?: string | null;
}

export const notificationView = (n: Notification) => ({
  id: n.id,
  type: n.type as NotificationType,
  title: n.title,
  body: n.body,
  link: n.link,
  created_at: n.createdAt.toISOString(),
  read_at: n.readAt?.toISOString() ?? null,
});

/** Inserts inside the caller's transaction. A repeated dedupe key is skipped, not an error. */
export async function notify(tx: Tx, rows: NewNotification[]) {
  if (!rows.length) return;
  await tx.notification.createMany({
    skipDuplicates: true,
    data: rows.map((r) => ({
      id: randomUUID(),
      userId: r.userId,
      type: r.type,
      title: r.title.slice(0, 160),
      body: r.body.slice(0, 500),
      link: r.link ?? null,
      dedupeKey: r.dedupeKey ?? null,
    })),
  });
}

/** The super admin (slot 1), when their account is approved. Group admins are not included. */
export async function adminUserIds(tx: Tx): Promise<string[]> {
  const slots = await tx.authorizedAdmin.findMany({ where: { slot: 1 } });
  if (!slots.length) return [];
  const users = await tx.user.findMany({
    where: {
      status: "approved",
      OR: slots.map((s) => ({
        emailNormalized: s.emailNormalized,
        memberId: s.memberId,
      })),
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export async function listNotifications(
  userId: string,
  q: z.infer<typeof notificationQuerySchema>,
) {
  const where = {
    userId,
    ...(q.unread === "1" ? { readAt: null } : {}),
  };
  const [total, rows] = await getPrisma().$transaction(
    [
      getPrisma().notification.count({ where }),
      getPrisma().notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return {
    items: rows.map(notificationView),
    total,
    page: q.page,
    page_size: q.page_size,
  };
}

export async function unreadCount(userId: string) {
  return {
    unread: await getPrisma().notification.count({
      where: { userId, readAt: null },
    }),
  };
}

async function throttle(userId: string) {
  const r = await checkRateLimit(RATE_LIMITS.notificationWrite.account, userId);
  if (!r.allowed) throw AppError.rateLimited(r.retryAfterSeconds);
}

export async function markRead(sessionId: string, id: string) {
  const first = await authority(getPrisma(), sessionId, "member");
  await throttle(first.user.id);
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "member");
    const row = await tx.notification.findFirst({
      where: { id, userId: a.user.id },
    });
    if (!row) throw AppError.notFound();
    if (row.readAt) return notificationView(row);
    return notificationView(
      await tx.notification.update({
        where: { id },
        data: { readAt: new Date() },
      }),
    );
  });
}

export async function markAllRead(sessionId: string) {
  const first = await authority(getPrisma(), sessionId, "member");
  await throttle(first.user.id);
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "member");
    const r = await tx.notification.updateMany({
      where: { userId: a.user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: r.count };
  });
}
