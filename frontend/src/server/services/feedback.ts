import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client";
import { getPrisma } from "../db/prisma";
import { mutate } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { checkRateLimit, RATE_LIMITS } from "../auth/rate-limit";
import { pageSchema, versionSchema } from "../http";
import { audit, authority } from "./identity";
import { adminUserIds, notify } from "./notifications";

const categorySchema = z.enum(["suggestion", "problem", "other"]);
const statusSchema = z.enum(["new", "reviewing", "done"]);
export const sendFeedbackSchema = z
  .object({
    category: categorySchema,
    message: z
      .string()
      .trim()
      .max(1000)
      // Counted in characters, as PostgreSQL does, not in UTF-16 units.
      .refine((s) => [...s].length >= 5, "Write at least 5 characters."),
  })
  .strict();
/** Leaving `reply` out keeps the current reply; null or blank removes it. */
export const updateFeedbackSchema = z
  .object({
    status: statusSchema,
    reply: z.string().trim().max(500).nullable().optional(),
    expected_version: versionSchema,
  })
  .strict();
export const feedbackQuerySchema = pageSchema
  .extend({ status: statusSchema.optional() })
  .strict();
export const myFeedbackQuerySchema = pageSchema.strict();

const include = { user: { select: { name: true } } } as const;
type Row = Prisma.FeedbackGetPayload<{ include: typeof include }>;
export const feedbackView = (r: Omit<Row, "user">) => ({
  id: r.id,
  category: r.category as z.infer<typeof categorySchema>,
  message: r.message,
  status: r.status as z.infer<typeof statusSchema>,
  reply: r.reply,
  replied_at: r.repliedAt?.toISOString() ?? null,
  created_at: r.createdAt.toISOString(),
  version: r.version,
});
const adminFeedbackView = (r: Row) => ({
  ...feedbackView(r),
  user_name: r.user.name,
  hidden_by_sender: r.senderHiddenAt !== null,
});
/** Never holds the message or the reply text, only whether a reply exists. */
const auditView = (r: Omit<Row, "user">): Prisma.InputJsonObject => ({
  category: r.category,
  status: r.status,
  has_reply: r.reply !== null,
  version: r.version,
});

export async function sendFeedback(
  sessionId: string,
  input: z.infer<typeof sendFeedbackSchema>,
  requestId: string,
) {
  const first = await authority(getPrisma(), sessionId, "member");
  const limit = await checkRateLimit(
    RATE_LIMITS.feedbackWrite.account,
    first.user.id,
  );
  if (!limit.allowed) throw AppError.rateLimited(limit.retryAfterSeconds);
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "member");
    const row = await tx.feedback.create({
      data: {
        id: randomUUID(),
        userId: a.user.id,
        category: input.category,
        message: input.message,
      },
    });
    await audit(
      tx,
      a.user,
      "feedback.send",
      "feedback",
      row.id,
      requestId,
      undefined,
      auditView(row),
    );
    await notify(
      tx,
      (await adminUserIds(tx)).map((userId) => ({
        userId,
        type: "feedback_new" as const,
        title: "New feedback",
        body: `${a.user.name} sent feedback.`,
        link: "/admin/feedback",
        dedupeKey: `fb-new:${row.id}:${userId}`,
      })),
    );
    return feedbackView(row);
  });
}

async function rowsFor(
  where: Prisma.FeedbackWhereInput,
  q: { page: number; page_size: number },
) {
  const [total, rows] = await getPrisma().$transaction(
    [
      getPrisma().feedback.count({ where }),
      getPrisma().feedback.findMany({
        where,
        include,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return { rows, total, page: q.page, page_size: q.page_size };
}
export async function listMyFeedback(
  userId: string,
  q: z.infer<typeof myFeedbackQuerySchema>,
) {
  const { rows, ...rest } = await rowsFor({ userId, senderHiddenAt: null }, q);
  return { items: rows.map(feedbackView), ...rest };
}
export async function listFeedback(q: z.infer<typeof feedbackQuerySchema>) {
  const { rows, ...rest } = await rowsFor(
    q.status ? { status: q.status } : {},
    q,
  );
  return { items: rows.map(adminFeedbackView), ...rest };
}

/** Removes the caller's own feedback from their list. The row stays for the super admin. */
export async function hideFeedback(
  sessionId: string,
  id: string,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "member");
    const row = await tx.feedback.findFirst({
      where: { id, userId: a.user.id },
    });
    if (!row) throw AppError.notFound();
    if (!row.senderHiddenAt) {
      await tx.feedback.update({
        where: { id },
        data: { senderHiddenAt: new Date() },
      });
      await audit(
        tx,
        a.user,
        "feedback.hide",
        "feedback",
        id,
        requestId,
        { hidden_by_sender: false },
        { hidden_by_sender: true },
      );
    }
    return { id, hidden: true };
  });
}

export async function updateFeedback(
  sessionId: string,
  id: string,
  input: z.infer<typeof updateFeedbackSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const old = await tx.feedback.findUnique({ where: { id }, include });
    if (!old) throw AppError.notFound();
    if (old.version !== input.expected_version)
      throw AppError.conflict(
        "STALE_VERSION",
        "Feedback changed. Please reload.",
      );
    const reply = input.reply === undefined ? old.reply : input.reply || null;
    const replyChanged = reply !== old.reply;
    const statusChanged = input.status !== old.status;
    // Saving without a change must not notify the sender again.
    if (!replyChanged && !statusChanged) return adminFeedbackView(old);
    const row = await tx.feedback.update({
      where: { id },
      data: {
        status: input.status,
        ...(replyChanged
          ? {
              reply,
              repliedBy: reply ? a.user.id : null,
              repliedAt: reply ? new Date() : null,
            }
          : {}),
        version: { increment: 1 },
      },
      include,
    });
    await audit(
      tx,
      a.user,
      "feedback.update",
      "feedback",
      id,
      requestId,
      auditView(old),
      auditView(row),
    );
    // The sender removed it from their list, so there is nothing for them to open.
    if (old.senderHiddenAt) return adminFeedbackView(row);
    const label = { new: "New", reviewing: "Reviewing", done: "Done" };
    const replied = replyChanged && reply !== null;
    await notify(tx, [
      {
        userId: row.userId,
        type: "feedback_reply",
        title: replied ? "Reply to your feedback" : "Feedback updated",
        body: [
          replied ? "An administrator replied to your feedback." : "",
          statusChanged
            ? `Your feedback is now marked ${label[input.status]}.`
            : "",
          replyChanged && !replied
            ? "The reply to your feedback was removed."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        link: "/feedback",
        dedupeKey: `fb-upd:${row.id}:${row.version}`,
      },
    ]);
    return adminFeedbackView(row);
  });
}
