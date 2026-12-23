import "server-only";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { TEAM_SIZE } from "../../lib/team";
import type { Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";

/** How an expense is divided and who paid it with their own money. */

export const amountSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/)
  .refine((s) => new Prisma.Decimal(s).gt(0), "Amount must be positive")
  .transform((s) => new Prisma.Decimal(s).toFixed(2));
const memberIds = z
  .array(z.uuid())
  .min(1)
  .max(500)
  .refine((ids) => new Set(ids).size === ids.length, "Members must be unique");
export const splitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }).strict(),
  z.object({ kind: z.literal("group"), group_id: z.uuid() }).strict(),
  z.object({ kind: z.literal("members"), member_ids: memberIds }).strict(),
]);
export const payersSchema = z
  .array(z.object({ member_id: z.uuid(), amount: amountSchema }).strict())
  .max(100)
  .refine(
    (rows) => new Set(rows.map((r) => r.member_id)).size === rows.length,
    "Each member can be listed once",
  );
export type SplitInput = z.infer<typeof splitSchema>;
export type PayerInput = z.infer<typeof payersSchema>;

/** Members are seated in the order they joined. */
export const seatOrder = [
  { createdAt: "asc" },
  { id: "asc" },
] satisfies Prisma.MemberOrderByWithRelationInput[];

/** Own money in active expenses: the part the team fund did not pay. */
export async function ownMoneyTotal(tx: Tx) {
  const sum = await tx.expensePayer.aggregate({
    where: { transaction: { status: "active" } },
    _sum: { amount: true },
  });
  return sum._sum.amount ?? new Prisma.Decimal(0);
}

export function assertPayersWithin(
  payers: { amount: string | Prisma.Decimal }[],
  amount: Prisma.Decimal,
) {
  const total = payers.reduce(
    (sum, p) => sum.plus(p.amount),
    new Prisma.Decimal(0),
  );
  if (total.gt(amount))
    throw AppError.validation(
      { paid_by: ["Own money cannot be more than the amount."] },
      "Own money cannot be more than the amount.",
    );
}

async function resolveSplit(tx: Tx, input: SplitInput) {
  if (input.kind === "everyone")
    return {
      kind: input.kind,
      divisor: Math.max(TEAM_SIZE, await tx.member.count()),
      members: [] as { memberId: string; seat: number }[],
    };
  const rows = await tx.member.findMany({
    where:
      input.kind === "group"
        ? { groupId: input.group_id }
        : { id: { in: input.member_ids } },
    select: { id: true },
    orderBy: seatOrder,
  });
  if (input.kind === "members" && rows.length !== input.member_ids.length)
    throw AppError.notFound();
  if (!rows.length)
    throw AppError.validation(
      { split: ["This group has no members."] },
      "This group has no members.",
    );
  return {
    kind: input.kind,
    divisor: rows.length,
    members: rows.map((m, seat) => ({ memberId: m.id, seat })),
  };
}

/**
 * Saves the split and the payers of a new expense, inside the caller's transaction.
 * A replacement that omits a field keeps what the original had.
 */
export async function saveExpenseMoney(
  tx: Tx,
  transactionId: string,
  amount: Prisma.Decimal,
  input: { split?: SplitInput; paid_by?: PayerInput },
  originalId?: string,
) {
  const payers = input.paid_by
    ? input.paid_by.map((p) => ({
        memberId: p.member_id,
        amount: new Prisma.Decimal(p.amount),
      }))
    : originalId
      ? (
          await tx.expensePayer.findMany({
            where: { transactionId: originalId },
          })
        ).map((p) => ({ memberId: p.memberId, amount: p.amount }))
      : [];
  assertPayersWithin(payers, amount);
  if (input.paid_by?.length) {
    const found = await tx.member.count({
      where: { id: { in: payers.map((p) => p.memberId) } },
    });
    if (found !== payers.length) throw AppError.notFound();
  }
  const kept =
    !input.split && originalId
      ? await tx.expenseSplit.findUnique({
          where: { transactionId: originalId },
          include: { members: { select: { memberId: true, seat: true } } },
        })
      : null;
  const split = kept
    ? {
        kind: kept.kind,
        divisor: kept.divisor,
        members: kept.members.map((m) => ({
          memberId: m.memberId,
          seat: m.seat,
        })),
      }
    : await resolveSplit(tx, input.split ?? { kind: "everyone" });
  await tx.expenseSplit.create({
    data: { transactionId, kind: split.kind, divisor: split.divisor },
  });
  if (split.members.length)
    await tx.expenseSplitMember.createMany({
      data: split.members.map((m) => ({ transactionId, ...m })),
    });
  if (payers.length)
    await tx.expensePayer.createMany({
      data: payers.map((p) => ({ transactionId, ...p })),
    });
  return {
    split: {
      kind: split.kind,
      divisor: split.divisor,
      member_ids: split.members.map((m) => m.memberId),
    },
    paid_by: payers.map((p) => ({
      member_id: p.memberId,
      amount: p.amount.toFixed(2),
    })),
  };
}

/** Current split and payers of one expense, to pre-fill the correction form. */
export async function expenseMoneyView(tx: Tx, id: string) {
  const expense = await tx.transaction.findUnique({ where: { id } });
  if (!expense || expense.kind !== "expense") throw AppError.notFound();
  const [split, payers] = await Promise.all([
    tx.expenseSplit.findUnique({
      where: { transactionId: id },
      include: { members: { select: { memberId: true } } },
    }),
    tx.expensePayer.findMany({
      where: { transactionId: id },
      include: { member: { select: { name: true } } },
    }),
  ]);
  const ids = split?.members.map((m) => m.memberId) ?? [];
  let groupId: string | null = null;
  if (split?.kind === "group") {
    // Offer "a group" only when some group still has exactly these members.
    const members = await tx.member.findMany({
      select: { id: true, groupId: true },
    });
    const first = members.find((m) => m.id === ids[0])?.groupId;
    const current = members.filter((m) => m.groupId === first);
    if (
      first &&
      current.length === ids.length &&
      current.every((m) => ids.includes(m.id))
    )
      groupId = first;
  }
  return {
    kind: (split?.kind ?? "everyone") as "everyone" | "group" | "members",
    divisor: split?.divisor ?? TEAM_SIZE,
    member_ids: ids,
    group_id: groupId,
    paid_by: payers.map((p) => ({
      member_id: p.memberId,
      name: p.member.name,
      amount: p.amount.toFixed(2),
    })),
  };
}
