import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma, type Transaction } from "../../generated/prisma/client";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { audit, authority, avatarUrl } from "./identity";
import { assertFundUsable } from "./funds";
import { notify } from "./notifications";
import {
  amountSchema,
  ownMoneyTotal,
  payersSchema,
  saveExpenseMoney,
  splitSchema,
} from "./expense-money";

export { amountSchema };
export const dateSchema = z.iso.date();
const description = z.string().trim().min(1).max(1000);
export const depositSchema = z
  .object({
    member_id: z.uuid(),
    amount: amountSchema,
    payment_date: dateSchema,
    fund_id: z.uuid().nullable().optional(),
    description,
  })
  .strict();
export const expenseSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    amount: amountSchema,
    expense_date: dateSchema,
    category: z.enum(["group", "collective"]),
    fund_id: z.uuid().nullable().optional(),
    group_id: z.uuid().nullable().optional(),
    associated_member_id: z.uuid().nullable().optional(),
    description,
    /** Members who used their own money; the team fund pays the rest. */
    paid_by: payersSchema.optional(),
    split: splitSchema.optional(),
  })
  .strict()
  .refine(
    (x) => (x.category === "group" ? !!x.group_id : !x.group_id),
    "Group category requires group_id; collective requires null group",
  );
export function today() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function assertNotFutureDate(date: string, field: string) {
  if (date > today()) {
    throw AppError.validation(
      { [field]: ["Future dates are not permitted."] },
      "Future transaction dates are not permitted.",
    );
  }
}
export async function assertNonNegativeBalance(tx: Tx) {
  const rows = await tx.transaction.groupBy({
    by: ["kind"],
    where: { status: "active" },
    _sum: { amount: true },
  });
  let deposits = new Prisma.Decimal(0);
  let expenses = new Prisma.Decimal(0);
  for (const row of rows) {
    const amount = row._sum.amount ?? new Prisma.Decimal(0);
    if (row.kind === "deposit") deposits = deposits.plus(amount);
    else expenses = expenses.plus(amount);
  }
  // The team fund pays only what members did not pay themselves.
  if (
    deposits
      .minus(expenses)
      .plus(await ownMoneyTotal(tx))
      .lt(0)
  ) {
    throw AppError.conflict(
      "INSUFFICIENT_FUNDS",
      "Collective balance cannot become negative.",
    );
  }
}
export function transactionView(
  t: Transaction & {
    replacedBy?: { id: string } | null;
    fund?: { name: string } | null;
  },
) {
  return {
    id: t.id,
    kind: t.kind,
    amount: t.amount.toFixed(2),
    currency: "PKR",
    business_date: t.businessDate.toISOString().slice(0, 10),
    title: t.title,
    description: t.description,
    member_id: t.memberId,
    member_name_snapshot: t.memberNameSnapshot,
    group_id: t.groupId,
    group_code_snapshot: t.groupCodeSnapshot,
    group_name_snapshot: t.groupNameSnapshot,
    fund_id: t.fundId,
    fund_name: t.fund?.name ?? null,
    expense_category: t.expenseCategory,
    recorded_by: t.recordedBy,
    recorded_by_name_snapshot: t.recordedByNameSnapshot,
    created_at: t.createdAt.toISOString(),
    status: t.status,
    voided_by: t.voidedBy,
    voided_at: t.voidedAt?.toISOString() ?? null,
    void_reason: t.voidReason,
    replaces_id: t.replacesId,
    replacement_id: t.replacedBy?.id ?? null,
  };
}
export async function summary(tx: Tx) {
  const rows = await tx.transaction.groupBy({
    by: ["kind", "expenseCategory"],
    where: { status: "active" },
    _sum: { amount: true },
  });
  let deposits = new Prisma.Decimal(0),
    expenses = new Prisma.Decimal(0),
    collective = new Prisma.Decimal(0);
  for (const row of rows) {
    const amount = row._sum.amount ?? new Prisma.Decimal(0);
    if (row.kind === "deposit") deposits = deposits.plus(amount);
    else {
      expenses = expenses.plus(amount);
      if (row.expenseCategory === "collective")
        collective = collective.plus(amount);
    }
  }
  return {
    currency: "PKR",
    total_deposits: deposits.toFixed(2),
    total_expenses: expenses.toFixed(2),
    collective_balance: deposits
      .minus(expenses)
      .plus(await ownMoneyTotal(tx))
      .toFixed(2),
    collective_category_expenses: collective.toFixed(2),
    member_count: await tx.member.count(),
    group_count: await tx.group.count(),
  };
}
type MemberWithAvatarAndGroup = Prisma.MemberGetPayload<{
  include: {
    group: true;
    user: { select: { id: true; avatar: { select: { version: true } } } };
    authorizedAdmin: { select: { slot: true } };
  };
}>;
const memberInclude = {
  group: true,
  user: { select: { id: true, avatar: { select: { version: true } } } },
  authorizedAdmin: { select: { slot: true } },
} satisfies Prisma.MemberInclude;
function toMemberView(
  member: MemberWithAvatarAndGroup,
  contribution: Prisma.Decimal,
  admin = false,
) {
  return {
    ...(admin
      ? { has_account: !!member.user, is_admin: !!member.authorizedAdmin }
      : {}),
    id: member.id,
    name: member.name,
    current_group: {
      id: member.group.id,
      code: member.group.code,
      name: member.group.name,
    },
    contribution: contribution.toFixed(2),
    avatar_url: avatarUrl(member.user?.id, member.user?.avatar?.version),
    version: member.version,
  };
}
export async function memberView(tx: Tx, id: string, admin = false) {
  const member = await tx.member.findUnique({
    where: { id },
    include: memberInclude,
  });
  if (!member) throw AppError.notFound();
  const total = await tx.transaction.aggregate({
    where: { kind: "deposit", status: "active", memberId: id },
    _sum: { amount: true },
  });
  return toMemberView(
    member,
    total._sum.amount ?? new Prisma.Decimal(0),
    admin,
  );
}
export async function memberViews(
  tx: Tx,
  where: Prisma.MemberWhereInput,
  skip: number,
  take: number,
  admin = false,
) {
  const members = await tx.member.findMany({
    where,
    include: memberInclude,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip,
    take,
  });
  if (members.length === 0) return [];
  const sums = await tx.transaction.groupBy({
    by: ["memberId"],
    where: {
      kind: "deposit",
      status: "active",
      memberId: { in: members.map((m) => m.id) },
    },
    _sum: { amount: true },
  });
  const totals = new Map(
    sums.map((s) => [s.memberId, s._sum.amount ?? new Prisma.Decimal(0)]),
  );
  return members.map((member) =>
    toMemberView(member, totals.get(member.id) ?? new Prisma.Decimal(0), admin),
  );
}
const groupInclude = {
  _count: { select: { members: true } },
  teamLead: { select: { id: true, name: true } },
} satisfies Prisma.GroupInclude;
export async function groupView(tx: Tx, id: string) {
  const group = await tx.group.findUnique({
    where: { id },
    include: groupInclude,
  });
  if (!group) throw AppError.notFound();
  const rows = await tx.transaction.groupBy({
    by: ["kind"],
    where: { groupId: id, status: "active" },
    _sum: { amount: true },
  });
  return {
    id: group.id,
    code: group.code,
    name: group.name,
    member_count: group._count.members,
    contribution: (
      rows.find((r) => r.kind === "deposit")?._sum.amount ??
      new Prisma.Decimal(0)
    ).toFixed(2),
    expenditure: (
      rows.find((r) => r.kind === "expense")?._sum.amount ??
      new Prisma.Decimal(0)
    ).toFixed(2),
    version: group.version,
    team_lead: group.teamLead ?? null,
  };
}
export async function groupViews(tx: Tx, q?: string) {
  const groups = await tx.group.findMany({
    where: { name: { contains: q, mode: "insensitive" } },
    include: groupInclude,
    orderBy: { code: "asc" },
  });
  if (groups.length === 0) return [];
  const sums = await tx.transaction.groupBy({
    by: ["groupId", "kind"],
    where: { status: "active", groupId: { in: groups.map((g) => g.id) } },
    _sum: { amount: true },
  });
  const total = (id: string, kind: string) =>
    (
      sums.find((r) => r.groupId === id && r.kind === kind)?._sum.amount ??
      new Prisma.Decimal(0)
    ).toFixed(2);
  return groups.map((group) => ({
    id: group.id,
    code: group.code,
    name: group.name,
    member_count: group._count.members,
    contribution: total(group.id, "deposit"),
    expenditure: total(group.id, "expense"),
    version: group.version,
    team_lead: group.teamLead ?? null,
  }));
}
async function insertDeposit(
  tx: Tx,
  actor: { id: string; name: string },
  input: z.infer<typeof depositSchema>,
  original?: Transaction,
) {
  assertNotFutureDate(input.payment_date, "payment_date");
  const member = await tx.member.findUnique({
    where: { id: input.member_id },
    include: { group: true },
  });
  if (!member) throw AppError.notFound();
  const fund = await assertFundUsable(tx, input.fund_id, original?.fundId);
  return tx.transaction.create({
    include: { fund: { select: { name: true } } },
    data: {
      id: randomUUID(),
      kind: "deposit",
      fundId: fund?.id ?? null,
      amount: new Prisma.Decimal(input.amount),
      businessDate: new Date(`${input.payment_date}T00:00:00Z`),
      description: input.description,
      memberId: member.id,
      memberNameSnapshot: member.name,
      groupId: member.groupId,
      groupCodeSnapshot: member.group.code,
      groupNameSnapshot: member.group.name,
      recordedBy: actor.id,
      recordedByNameSnapshot: actor.name,
      status: "active",
      replacesId: original?.id,
    },
  });
}
async function insertExpense(
  tx: Tx,
  actor: { id: string; name: string },
  input: z.infer<typeof expenseSchema>,
  original?: Transaction,
) {
  assertNotFutureDate(input.expense_date, "expense_date");
  const group =
    input.category === "group" && input.group_id
      ? await tx.group.findUnique({ where: { id: input.group_id } })
      : null;
  if (input.category === "group" && !group) throw AppError.notFound();
  const member = input.associated_member_id
    ? await tx.member.findUnique({
        where: { id: input.associated_member_id },
      })
    : null;
  if (input.associated_member_id && !member) throw AppError.notFound();
  const fund = await assertFundUsable(tx, input.fund_id, original?.fundId);
  const row = await tx.transaction.create({
    include: { fund: { select: { name: true } } },
    data: {
      id: randomUUID(),
      kind: "expense",
      fundId: fund?.id ?? null,
      amount: new Prisma.Decimal(input.amount),
      businessDate: new Date(`${input.expense_date}T00:00:00Z`),
      expenseCategory: input.category,
      title: input.title,
      description: input.description,
      memberId: member?.id ?? null,
      memberNameSnapshot: member?.name ?? null,
      groupId: group?.id ?? null,
      groupCodeSnapshot: group?.code ?? null,
      groupNameSnapshot: group?.name ?? null,
      recordedBy: actor.id,
      recordedByNameSnapshot: actor.name,
      status: "active",
      replacesId: original?.id,
    },
  });
  const money = await saveExpenseMoney(
    tx,
    row.id,
    row.amount,
    input,
    original?.id,
  );
  return { row, money };
}
export async function financialWrite(
  sessionId: string,
  operation: "deposit" | "expense" | "void" | "replace",
  key: string,
  payload: unknown,
  requestId: string,
  id?: string,
) {
  z.uuid().parse(key);
  const input =
    operation === "deposit"
      ? depositSchema.parse(payload)
      : operation === "expense"
        ? expenseSchema.parse(payload)
        : z
            .object({
              reason: z.string().trim().min(5).max(500),
              ...(operation === "replace"
                ? { replacement: z.union([depositSchema, expenseSchema]) }
                : {}),
            })
            .strict()
            .parse(payload);
  const operationKey = `${operation}${id ? `:${id}` : ""}`;
  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest();
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const receipt = await tx.idempotencyRequest.findUnique({
      where: {
        actorUserId_operation_key: {
          actorUserId: a.user.id,
          operation: operationKey,
          key,
        },
      },
    });
    if (receipt) {
      if (!Buffer.from(receipt.requestHash).equals(requestHash))
        throw AppError.conflict(
          "IDEMPOTENCY_CONFLICT",
          "Key was used with different content.",
        );
      return { status: receipt.responseStatus, body: receipt.responseBody };
    }
    let responseBody: Prisma.InputJsonObject;
    const status = operation === "void" ? 200 : 201;
    if (operation === "deposit") {
      const row = await insertDeposit(tx, a.user, depositSchema.parse(input));
      responseBody = transactionView(row);
      await audit(
        tx,
        a.user,
        "deposit.create",
        "transaction",
        row.id,
        requestId,
        undefined,
        responseBody,
      );
      const payer = row.memberId
        ? await tx.user.findUnique({
            where: { memberId: row.memberId },
            select: { id: true, status: true },
          })
        : null;
      if (payer?.status === "approved")
        await notify(tx, [
          {
            userId: payer.id,
            type: "payment_recorded",
            title: "Payment recorded",
            body: `PKR ${row.amount.toFixed(2)} was recorded${row.fund ? ` for ${row.fund.name}` : ""} on ${row.businessDate.toISOString().slice(0, 10)}.`,
            link: "/deposits",
            dedupeKey: `payment:${row.id}`,
          },
        ]);
    } else if (operation === "expense") {
      const { row, money } = await insertExpense(
        tx,
        a.user,
        expenseSchema.parse(input),
      );
      await assertNonNegativeBalance(tx);
      responseBody = transactionView(row);
      await audit(
        tx,
        a.user,
        "expense.create",
        "transaction",
        row.id,
        requestId,
        undefined,
        { ...transactionView(row), ...money },
      );
    } else {
      const original = await tx.transaction.findUnique({
        where: { id: z.uuid().parse(id) },
        include: { fund: { select: { name: true } } },
      });
      if (!original) throw AppError.notFound();
      if (original.status !== "active")
        throw AppError.conflict(
          "ALREADY_CORRECTED",
          "Transaction has already been corrected.",
        );
      const correction = z
        .object({ reason: z.string(), replacement: z.unknown().optional() })
        .parse(input);
      const voided = await tx.transaction.update({
        where: { id: original.id },
        include: { fund: { select: { name: true } } },
        data: {
          status: "voided",
          voidedBy: a.user.id,
          voidedAt: new Date(),
          voidReason: correction.reason,
        },
      });
      responseBody = transactionView(voided);
      await audit(
        tx,
        a.user,
        "transaction.void",
        "transaction",
        original.id,
        requestId,
        transactionView(original),
        responseBody,
        correction.reason,
      );
      if (operation === "replace") {
        let replacement;
        let money = {};
        if (original.kind === "deposit")
          replacement = await insertDeposit(
            tx,
            a.user,
            depositSchema.parse(correction.replacement),
            original,
          );
        else
          ({ row: replacement, money } = await insertExpense(
            tx,
            a.user,
            expenseSchema.parse(correction.replacement),
            original,
          ));
        await assertNonNegativeBalance(tx);
        await audit(
          tx,
          a.user,
          original.kind === "deposit" ? "deposit.replace" : "expense.replace",
          "transaction",
          replacement.id,
          requestId,
          undefined,
          { ...transactionView(replacement), ...money },
          correction.reason,
        );
        responseBody = {
          original: transactionView({
            ...voided,
            replacedBy: { id: replacement.id },
          }),
          replacement: transactionView(replacement),
        };
      } else {
        await assertNonNegativeBalance(tx);
      }
    }
    await tx.idempotencyRequest.create({
      data: {
        id: randomUUID(),
        actorUserId: a.user.id,
        operation: operationKey,
        key,
        requestHash,
        responseStatus: status,
        responseBody,
      },
    });
    return { status, body: responseBody };
  });
}
