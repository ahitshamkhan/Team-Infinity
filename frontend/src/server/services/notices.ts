import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { getPrisma } from "../db/prisma";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { checkRateLimit, RATE_LIMITS } from "../auth/rate-limit";
import { pageSchema } from "../http";
import { audit, authority } from "./identity";
import { amountSchema } from "./finance";
import { notify } from "./notifications";
import { sendNoticeEmails } from "./mail";
import { noticeVisibleTo, sortNotices } from "./notice-rules";

const title = z.string().trim().min(1).max(120);
const noticeBody = z.string().trim().min(1).max(2000);
const kind = z.enum(["payment_due", "purchase", "general"]);
const audience = z.enum(["everyone", "fund_members"]);

export const createNoticeSchema = z
  .object({
    title,
    body: noticeBody,
    kind,
    fund_id: z.uuid().nullable().optional(),
    amount: amountSchema.nullable().optional(),
    due_at: z.iso.datetime().nullable().optional(),
    audience: audience.default("everyone"),
    important: z.boolean().default(true),
    send_email: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.audience === "everyone" || !!v.fund_id, {
    message: "fund_id is required for fund_members notices",
    path: ["fund_id"],
  });
export const updateNoticeSchema = z
  .object({
    title: title.optional(),
    body: noticeBody.optional(),
    kind: kind.optional(),
    fund_id: z.uuid().nullable().optional(),
    amount: amountSchema.nullable().optional(),
    due_at: z.iso.datetime().nullable().optional(),
    audience: audience.optional(),
    important: z.boolean().optional(),
    archived: z.boolean().optional(),
    send_email: z.boolean().optional(),
    expected_version: z.number().int().positive(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).some((k) => k !== "expected_version"),
    "A change is required",
  );
export const noticeQuerySchema = pageSchema.strict();

type NoticeRow = Prisma.NoticeGetPayload<{
  include: { fund: { select: { name: true } } };
}>;
export const noticeView = (n: NoticeRow) => ({
  id: n.id,
  title: n.title,
  body: n.body,
  kind: n.kind as "payment_due" | "purchase" | "general",
  fund_id: n.fundId,
  fund_name: n.fund?.name ?? null,
  amount: n.amount?.toFixed(2) ?? null,
  due_at: n.dueAt?.toISOString() ?? null,
  audience: n.audience as "everyone" | "fund_members",
  important: n.important,
  email_sent_at: n.emailSentAt?.toISOString() ?? null,
  created_by: n.createdBy,
  created_at: n.createdAt.toISOString(),
  archived_at: n.archivedAt?.toISOString() ?? null,
  version: n.version,
});
const auditView = (n: NoticeRow): Prisma.InputJsonObject => ({
  title: n.title,
  kind: n.kind,
  fund_id: n.fundId,
  amount: n.amount?.toFixed(2) ?? null,
  due_at: n.dueAt?.toISOString() ?? null,
  audience: n.audience,
  important: n.important,
  archived_at: n.archivedAt?.toISOString() ?? null,
  version: n.version,
});
const withFund = { fund: { select: { name: true } } } as const;

/** Funds a member belongs to: everyone-funds plus funds that list them. */
export async function memberFundIds(tx: Tx, memberId: string | null) {
  const ids = new Set<string>();
  const funds = await tx.fund.findMany({
    where: {
      OR: [
        { appliesTo: "everyone" },
        ...(memberId
          ? [{ appliesTo: "selected", members: { some: { memberId } } }]
          : []),
      ],
    },
    select: { id: true },
  });
  for (const f of funds) ids.add(f.id);
  return ids;
}

/** Approved users a notice reaches. */
async function recipients(tx: Tx, n: { audience: string; fundId: string | null }) {
  let memberFilter: Prisma.UserWhereInput = {};
  if (n.audience === "fund_members") {
    const fund = n.fundId
      ? await tx.fund.findUnique({
          where: { id: n.fundId },
          include: { members: { select: { memberId: true } } },
        })
      : null;
    if (!fund || fund.appliesTo === "none") return [];
    if (fund.appliesTo === "selected")
      memberFilter = {
        memberId: { in: fund.members.map((m) => m.memberId) },
      };
  }
  return tx.user.findMany({
    where: { status: "approved", memberId: { not: null }, ...memberFilter },
    select: { id: true, emailNormalized: true, emailVerifiedAt: true },
  });
}

export async function listNotices(
  sessionId: string,
  q: z.infer<typeof noticeQuerySchema>,
) {
  return getPrisma().$transaction(
    async (tx) => {
      const a = await authority(tx, sessionId, "member");
      const fundIds = await memberFundIds(tx, a.user.memberId);
      const rows = await tx.notice.findMany({
        where: { archivedAt: null },
        include: withFund,
      });
      const visible = sortNotices(
        rows.filter((r) => noticeVisibleTo(r, { isAdmin: a.isAdmin, fundIds })),
      );
      return {
        items: visible
          .slice((q.page - 1) * q.page_size, q.page * q.page_size)
          .map(noticeView),
        total: visible.length,
        page: q.page,
        page_size: q.page_size,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

async function throttle(userId: string) {
  const r = await checkRateLimit(RATE_LIMITS.noticeWrite.account, userId);
  if (!r.allowed) throw AppError.rateLimited(r.retryAfterSeconds);
}
async function assertFundExists(tx: Tx, fundId: string | null | undefined) {
  if (fundId && !(await tx.fund.findUnique({ where: { id: fundId } })))
    throw AppError.notFound();
}
const dueLine = (n: NoticeRow) =>
  [
    n.amount ? `Amount: PKR ${n.amount.toFixed(2)}` : null,
    n.dueAt ? `Due: ${n.dueAt.toISOString().slice(0, 10)}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

/** Claims the single email send inside the transaction; returns recipients to mail after commit. */
async function claimEmail(tx: Tx, n: NoticeRow) {
  const claimed = await tx.notice.updateMany({
    where: { id: n.id, emailSentAt: null, archivedAt: null },
    data: { emailSentAt: new Date() },
  });
  if (claimed.count !== 1) return null;
  const users = await recipients(tx, n);
  return users
    .filter((u) => u.emailVerifiedAt)
    .map((u) => u.emailNormalized);
}
async function sendAfterCommit(n: NoticeRow, to: string[] | null) {
  if (!to?.length) return;
  try {
    const r = await sendNoticeEmails(
      to,
      `Collective Finance notice: ${n.title}`,
      [n.title, "", n.body, "", dueLine(n)].join("\n").trim(),
    );
    if (r.failed)
      console.error(
        `notice ${n.id}: ${r.failed} of ${to.length} emails failed`,
      );
  } catch {
    console.error(`notice ${n.id}: email delivery failed`);
  }
}

export async function createNotice(
  sessionId: string,
  input: z.infer<typeof createNoticeSchema>,
  requestId: string,
) {
  await throttle((await authority(getPrisma(), sessionId, "admin")).user.id);
  let mailTo: string[] | null = null;
  const result = await mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    await assertFundExists(tx, input.fund_id);
    const created = await tx.notice.create({
      data: {
        id: randomUUID(),
        title: input.title,
        body: input.body,
        kind: input.kind,
        fundId: input.fund_id ?? null,
        amount:
          input.amount == null ? null : new Prisma.Decimal(input.amount),
        dueAt: input.due_at ? new Date(input.due_at) : null,
        audience: input.audience,
        important: input.important,
        createdBy: a.user.id,
      },
      include: withFund,
    });
    await audit(
      tx,
      a.user,
      "notice.create",
      "notice",
      created.id,
      requestId,
      undefined,
      auditView(created),
    );
    const users = await recipients(tx, created);
    await notify(
      tx,
      users.map((u) => ({
        userId: u.id,
        type: "notice" as const,
        title: created.title,
        body: created.body,
        link: "/overview",
        dedupeKey: `notice:${created.id}:${u.id}`,
      })),
    );
    if (input.send_email) mailTo = await claimEmail(tx, created);
    return tx.notice.findUniqueOrThrow({
      where: { id: created.id },
      include: withFund,
    });
  });
  await sendAfterCommit(result, mailTo);
  return noticeView(result);
}

export async function updateNotice(
  sessionId: string,
  id: string,
  input: z.infer<typeof updateNoticeSchema>,
  requestId: string,
) {
  await throttle((await authority(getPrisma(), sessionId, "admin")).user.id);
  let mailTo: string[] | null = null;
  const result = await mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const old = await tx.notice.findUnique({ where: { id }, include: withFund });
    if (!old) throw AppError.notFound();
    if (old.version !== input.expected_version)
      throw AppError.conflict("STALE_VERSION", "Notice changed. Please reload.");
    const nextAudience = input.audience ?? old.audience;
    const nextFund = input.fund_id === undefined ? old.fundId : input.fund_id;
    if (nextAudience === "fund_members" && !nextFund)
      throw AppError.validation(
        { fund_id: ["fund_id is required for fund_members notices"] },
        "Validation failed.",
      );
    if (input.fund_id) await assertFundExists(tx, input.fund_id);
    const archiving = input.archived === true && !old.archivedAt;
    const row = await tx.notice.update({
      where: { id },
      include: withFund,
      data: {
        title: input.title,
        body: input.body,
        kind: input.kind,
        fundId: input.fund_id,
        amount:
          input.amount === undefined
            ? undefined
            : input.amount === null
              ? null
              : new Prisma.Decimal(input.amount),
        dueAt:
          input.due_at === undefined
            ? undefined
            : input.due_at === null
              ? null
              : new Date(input.due_at),
        audience: input.audience,
        important: input.important,
        archivedAt:
          input.archived === undefined
            ? undefined
            : input.archived
              ? (old.archivedAt ?? new Date())
              : null,
        version: { increment: 1 },
      },
    });
    await audit(
      tx,
      a.user,
      archiving ? "notice.archive" : "notice.update",
      "notice",
      id,
      requestId,
      auditView(old),
      auditView(row),
    );
    if (input.send_email) mailTo = await claimEmail(tx, row);
    return tx.notice.findUniqueOrThrow({ where: { id }, include: withFund });
  });
  await sendAfterCommit(result, mailTo);
  return noticeView(result);
}
