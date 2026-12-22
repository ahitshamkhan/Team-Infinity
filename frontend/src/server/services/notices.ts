import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { displayNoticeDue, itemLines } from "../../lib/notice-format";
import { getPrisma } from "../db/prisma";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { checkRateLimit, RATE_LIMITS } from "../auth/rate-limit";
import { pageSchema } from "../http";
import { audit, authority } from "./identity";
import { amountSchema } from "./finance";
import { fundAuditView, loadFundTable, type FundTableX } from "./funds";
import { notify } from "./notifications";
import { sendNoticeEmails } from "./mail";
import {
  myNoticeStatus,
  noticeAppliesTo,
  noticeVisibleTo,
  sortNotices,
  uniqueFundName,
} from "./notice-rules";

const title = z.string().trim().min(1).max(120);
const noticeBody = z.string().trim().min(1).max(2000);
const kind = z.enum(["payment_due", "purchase", "general"]);
const audience = z.enum(["everyone", "groups", "fund_members"]);
const items = z
  .string()
  .trim()
  .max(2000)
  .nullable()
  .optional()
  .transform((v) => (v === "" ? null : v));
const groupIds = z.array(z.uuid()).max(50);
const noticeFields = {
  items,
  purchase_at: z.iso.datetime().nullable().optional(),
  total_cost: amountSchema.nullable().optional(),
  per_person_amount: amountSchema.nullable().optional(),
  fund_id: z.uuid().nullable().optional(),
  amount: amountSchema.nullable().optional(),
  due_at: z.iso.datetime().nullable().optional(),
  group_ids: groupIds,
  create_fund: z.boolean().optional(),
};

export const createNoticeSchema = z
  .object({
    title,
    body: noticeBody,
    kind,
    ...noticeFields,
    group_ids: groupIds.default([]),
    audience: audience.default("everyone"),
    important: z.boolean().default(true),
    send_email: z.boolean().default(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    const bad = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (v.audience === "fund_members" && !v.fund_id)
      bad("fund_id", "fund_id is required for fund_members notices");
    if (v.audience === "groups" && !new Set(v.group_ids).size)
      bad("group_ids", "Choose at least one group");
    if (v.create_fund === true) {
      if (v.per_person_amount == null)
        bad("per_person_amount", "Each person pays is required for a new fund");
      if (v.fund_id)
        bad("fund_id", "Choose a fund or create a new one, not both");
      if (v.audience === "fund_members")
        bad("create_fund", "A new fund cannot be created for fund members");
    }
  });
export const updateNoticeSchema = z
  .object({
    title: title.optional(),
    body: noticeBody.optional(),
    kind: kind.optional(),
    ...noticeFields,
    group_ids: groupIds.optional(),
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

const withRels = {
  fund: { select: { name: true } },
  groups: {
    include: { group: { select: { id: true, code: true, name: true } } },
  },
} as const;
type NoticeRow = Prisma.NoticeGetPayload<{ include: typeof withRels }>;

/** What the viewer needs to see a notice from their own side. */
export interface ViewerCtx {
  isAdmin: boolean;
  memberId: string | null;
  groupId: string | null;
  fundIds: ReadonlySet<string>;
  /** Loaded only when some notice is linked to a fund. */
  table: FundTableX | null;
}
const groupIdsOf = (n: NoticeRow) => n.groups.map((g) => g.groupId);

export const noticeView = (n: NoticeRow, v: ViewerCtx) => {
  const appliesToMe = noticeAppliesTo(
    { audience: n.audience, fundId: n.fundId, groupIds: groupIdsOf(n) },
    v,
  );
  const fund = n.fundId ? v.table?.funds.find((f) => f.id === n.fundId) : null;
  const me = v.memberId
    ? v.table?.people.find((p) => p.member_id === v.memberId)
    : undefined;
  const owed = n.fundId ? (me?.owed[n.fundId] ?? null) : null;
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    kind: n.kind as "payment_due" | "purchase" | "general",
    items: n.items,
    fund_id: n.fundId,
    fund_name: n.fund?.name ?? null,
    amount: n.amount?.toFixed(2) ?? null,
    total_cost: n.totalCost?.toFixed(2) ?? null,
    per_person_amount: n.perPersonAmount?.toFixed(2) ?? null,
    purchase_at: n.purchaseAt?.toISOString() ?? null,
    due_at: n.dueAt?.toISOString() ?? null,
    audience: n.audience as "everyone" | "groups" | "fund_members",
    groups: n.groups
      .map((g) => ({ id: g.group.id, code: g.group.code, name: g.group.name }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    important: n.important,
    email_sent_at: n.emailSentAt?.toISOString() ?? null,
    created_by: n.createdBy,
    created_at: n.createdAt.toISOString(),
    archived_at: n.archivedAt?.toISOString() ?? null,
    version: n.version,
    applies_to_me: appliesToMe,
    my_owed: owed,
    my_status: myNoticeStatus(
      appliesToMe,
      owed,
      n.fundId ? (me?.extension_status[n.fundId] ?? null) : null,
    ),
    progress:
      fund && fund.expected_total
        ? { collected: fund.collected, expected: fund.expected_total }
        : null,
  };
};
const auditView = (n: NoticeRow): Prisma.InputJsonObject => ({
  title: n.title,
  kind: n.kind,
  fund_id: n.fundId,
  amount: n.amount?.toFixed(2) ?? null,
  total_cost: n.totalCost?.toFixed(2) ?? null,
  per_person_amount: n.perPersonAmount?.toFixed(2) ?? null,
  purchase_at: n.purchaseAt?.toISOString() ?? null,
  due_at: n.dueAt?.toISOString() ?? null,
  audience: n.audience,
  group_ids: groupIdsOf(n).sort(),
  items: n.items,
  important: n.important,
  archived_at: n.archivedAt?.toISOString() ?? null,
  version: n.version,
});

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

async function viewerCtx(
  tx: Tx,
  a: { isAdmin: boolean; user: { memberId: string | null } },
  rows: NoticeRow[],
): Promise<ViewerCtx> {
  const memberId = a.user.memberId;
  const member = memberId
    ? await tx.member.findUnique({
        where: { id: memberId },
        select: { groupId: true },
      })
    : null;
  return {
    isAdmin: a.isAdmin,
    memberId,
    groupId: member?.groupId ?? null,
    fundIds: await memberFundIds(tx, memberId),
    table: rows.some((r) => r.fundId) ? await loadFundTable(tx) : null,
  };
}

/** Approved users a notice reaches. */
export async function noticeRecipients(
  tx: Tx,
  n: { id: string; audience: string; fundId: string | null },
) {
  let memberFilter: Prisma.UserWhereInput = {};
  if (n.audience === "groups") {
    const rows = await tx.noticeGroup.findMany({
      where: { noticeId: n.id },
      select: { groupId: true },
    });
    memberFilter = {
      member: { groupId: { in: rows.map((r) => r.groupId) } },
    };
  } else if (n.audience === "fund_members") {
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
  access?: Awaited<ReturnType<typeof authority>>,
) {
  return getPrisma().$transaction(
    async (tx) => {
      const a = access ?? (await authority(tx, sessionId, "member"));
      const rows = await tx.notice.findMany({
        where: { archivedAt: null },
        include: withRels,
      });
      const ctx = await viewerCtx(tx, a, rows);
      const visible = sortNotices(
        rows.map((r) => ({ r, groupIds: groupIdsOf(r), ...r })),
      ).filter((n) => noticeVisibleTo(n, ctx));
      return {
        items: visible
          .slice((q.page - 1) * q.page_size, q.page * q.page_size)
          .map((n) => noticeView(n.r, ctx)),
        total: visible.length,
        page: q.page,
        page_size: q.page_size,
      };
    },
    { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 15000 },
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
async function assertGroupsExist(tx: Tx, ids: string[]) {
  if (
    ids.length &&
    (await tx.group.count({ where: { id: { in: ids } } })) !== ids.length
  )
    throw AppError.notFound();
}
const dec = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Prisma.Decimal(v);
const when = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Date(v);

/** Plain-text email: the message, the item list and the money and date lines. */
export function noticeEmailText(n: NoticeRow) {
  const list = itemLines(n.items).map((i) => `- ${i}`);
  return [
    n.title,
    "",
    n.body,
    ...(list.length ? ["", "Items:", ...list] : []),
    "",
    [
      n.purchaseAt
        ? `Purchase: ${displayNoticeDue(n.purchaseAt.toISOString())}`
        : null,
      n.dueAt ? `Due: ${displayNoticeDue(n.dueAt.toISOString())}` : null,
      n.totalCost ? `Total cost: PKR ${n.totalCost.toFixed(2)}` : null,
      n.perPersonAmount
        ? `Each pays: PKR ${n.perPersonAmount.toFixed(2)}`
        : n.amount
          ? `Amount: PKR ${n.amount.toFixed(2)}`
          : null,
    ]
      .filter(Boolean)
      .join(" | "),
  ]
    .join("\n")
    .trim();
}

/** Claims the single email send inside the transaction; returns recipients to mail after commit. */
async function claimEmail(tx: Tx, n: NoticeRow) {
  const claimed = await tx.notice.updateMany({
    where: { id: n.id, emailSentAt: null, archivedAt: null },
    data: { emailSentAt: new Date() },
  });
  if (claimed.count !== 1) return null;
  const users = await noticeRecipients(tx, n);
  return users.filter((u) => u.emailVerifiedAt).map((u) => u.emailNormalized);
}
async function sendAfterCommit(n: NoticeRow, to: string[] | null) {
  if (!to?.length) return;
  try {
    const r = await sendNoticeEmails(to, n.title, noticeEmailText(n));
    if (r.failed)
      console.error(
        `notice ${n.id}: ${r.failed} of ${to.length} emails failed`,
      );
  } catch {
    console.error(`notice ${n.id}: email delivery failed`);
  }
}

/** Creates the collection fund for a notice in the caller's transaction and returns its id. */
async function createNoticeFund(
  tx: Tx,
  a: { user: { id: string; name: string } },
  f: {
    title: string;
    perPerson: string;
    dueAt: Date | null;
    audience: string;
    groupIds: string[];
  },
  requestId: string,
) {
  const taken = new Set(
    (await tx.fund.findMany({ select: { name: true } })).map((x) => x.name),
  );
  const everyone = f.audience === "everyone";
  const memberIds = everyone
    ? []
    : (
        await tx.member.findMany({
          where: { groupId: { in: f.groupIds } },
          select: { id: true },
        })
      ).map((m) => m.id);
  if (!everyone && !memberIds.length)
    throw AppError.validation(
      { group_ids: ["The chosen groups have no members to collect from."] },
      "Validation failed.",
    );
  const fund = await tx.fund.create({
    data: {
      id: randomUUID(),
      name: uniqueFundName(f.title, taken),
      perPersonAmount: new Prisma.Decimal(f.perPerson),
      appliesTo: everyone ? "everyone" : "selected",
      inSummary: true,
      sortOrder: 0,
      dueAt: f.dueAt,
      status: "open",
      createdBy: a.user.id,
    },
  });
  if (memberIds.length)
    await tx.fundMember.createMany({
      data: memberIds.map((memberId) => ({ fundId: fund.id, memberId })),
    });
  await audit(
    tx,
    a.user,
    "fund.create",
    "fund",
    fund.id,
    requestId,
    undefined,
    fundAuditView(fund),
  );
  return fund.id;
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
    const gids =
      input.audience === "groups" ? [...new Set(input.group_ids)] : [];
    await assertFundExists(tx, input.fund_id);
    await assertGroupsExist(tx, gids);
    const makeFund =
      input.create_fund ??
      ((input.kind === "purchase" || input.kind === "payment_due") &&
        input.per_person_amount != null &&
        input.audience !== "fund_members" &&
        !input.fund_id);
    let fundId = input.fund_id ?? null;
    if (makeFund) {
      if (input.per_person_amount == null)
        throw AppError.validation(
          {
            per_person_amount: ["Each person pays is required for a new fund"],
          },
          "Validation failed.",
        );
      fundId = await createNoticeFund(
        tx,
        a,
        {
          title: input.title,
          perPerson: input.per_person_amount,
          dueAt: when(input.purchase_at ?? input.due_at) ?? null,
          audience: input.audience,
          groupIds: gids,
        },
        requestId,
      );
    }
    const created = await tx.notice.create({
      data: {
        id: randomUUID(),
        title: input.title,
        body: input.body,
        kind: input.kind,
        items: input.items ?? null,
        fundId,
        amount: dec(input.amount) ?? null,
        totalCost: dec(input.total_cost) ?? null,
        perPersonAmount: dec(input.per_person_amount) ?? null,
        purchaseAt: when(input.purchase_at) ?? null,
        dueAt: when(input.due_at) ?? null,
        audience: input.audience,
        important: input.important,
        createdBy: a.user.id,
        groups: { create: gids.map((groupId) => ({ groupId })) },
      },
      include: withRels,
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
    const users = await noticeRecipients(tx, created);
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
    const row = await tx.notice.findUniqueOrThrow({
      where: { id: created.id },
      include: withRels,
    });
    return { row, ctx: await viewerCtx(tx, a, [row]) };
  });
  await sendAfterCommit(result.row, mailTo);
  return noticeView(result.row, result.ctx);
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
    const old = await tx.notice.findUnique({
      where: { id },
      include: withRels,
    });
    if (!old) throw AppError.notFound();
    if (old.version !== input.expected_version)
      throw AppError.conflict(
        "STALE_VERSION",
        "Notice changed. Please reload.",
      );
    const nextAudience = input.audience ?? old.audience;
    const nextFund = input.fund_id === undefined ? old.fundId : input.fund_id;
    const nextGroups =
      nextAudience === "groups"
        ? [...new Set(input.group_ids ?? groupIdsOf(old))]
        : [];
    if (nextAudience === "fund_members" && !nextFund)
      throw AppError.validation(
        { fund_id: ["fund_id is required for fund_members notices"] },
        "Validation failed.",
      );
    if (nextAudience === "groups" && !nextGroups.length)
      throw AppError.validation(
        { group_ids: ["Choose at least one group"] },
        "Validation failed.",
      );
    if (input.fund_id) await assertFundExists(tx, input.fund_id);
    await assertGroupsExist(tx, nextGroups);
    let fundId = input.fund_id;
    if (input.create_fund === true) {
      if (nextFund)
        throw AppError.conflict(
          "NOTICE_HAS_FUND",
          "This notice already collects through a fund.",
        );
      if (nextAudience === "fund_members")
        throw AppError.validation(
          { create_fund: ["A new fund cannot be created for fund members"] },
          "Validation failed.",
        );
      const perPerson =
        input.per_person_amount === undefined
          ? old.perPersonAmount?.toFixed(2)
          : input.per_person_amount;
      if (!perPerson)
        throw AppError.validation(
          {
            per_person_amount: ["Each person pays is required for a new fund"],
          },
          "Validation failed.",
        );
      const dueAt =
        when(
          input.purchase_at === undefined
            ? (old.purchaseAt?.toISOString() ?? null)
            : input.purchase_at,
        ) ??
        when(
          input.due_at === undefined
            ? (old.dueAt?.toISOString() ?? null)
            : input.due_at,
        ) ??
        null;
      fundId = await createNoticeFund(
        tx,
        a,
        {
          title: input.title ?? old.title,
          perPerson,
          dueAt,
          audience: nextAudience,
          groupIds: nextGroups,
        },
        requestId,
      );
    }
    const archiving = input.archived === true && !old.archivedAt;
    const listChanged =
      input.group_ids !== undefined || nextAudience !== old.audience;
    if (listChanged) {
      await tx.noticeGroup.deleteMany({ where: { noticeId: id } });
      if (nextGroups.length)
        await tx.noticeGroup.createMany({
          data: nextGroups.map((groupId) => ({ noticeId: id, groupId })),
        });
    }
    const row = await tx.notice.update({
      where: { id },
      include: withRels,
      data: {
        title: input.title,
        body: input.body,
        kind: input.kind,
        items: input.items,
        fundId,
        amount: dec(input.amount),
        totalCost: dec(input.total_cost),
        perPersonAmount: dec(input.per_person_amount),
        purchaseAt: when(input.purchase_at),
        dueAt: when(input.due_at),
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
    const fresh = await tx.notice.findUniqueOrThrow({
      where: { id },
      include: withRels,
    });
    return { row: fresh, ctx: await viewerCtx(tx, a, [fresh]) };
  });
  await sendAfterCommit(result.row, mailTo);
  return noticeView(result.row, result.ctx);
}
