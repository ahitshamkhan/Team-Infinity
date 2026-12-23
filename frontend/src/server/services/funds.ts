import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { audit, authority } from "./identity";
import {
  computeFundTable,
  type AppliesTo,
  type FundInput,
  type FundTable,
} from "./fund-math";
import {
  effectiveDueAt,
  extensionStatusOf,
  type ExtensionStatus,
} from "./notice-rules";

export type FundTableX = Omit<FundTable, "people"> & {
  people: (FundTable["people"][number] & {
    /** fund id -> approved extension date if any, else the fund due date; null when not in the fund. */
    effective_due_at: Record<string, string | null>;
    /** fund id -> pending / approved / latest rejected or cancelled; null when none. */
    extension_status: Record<string, ExtensionStatus | null>;
  })[];
};

// Zero is allowed here (unlike transaction amounts): a fund may carry a 0.00 per-person amount.
const fundAmountSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/)
  .transform((s) => new Prisma.Decimal(s).toFixed(2));
const fundName = z.string().trim().min(1).max(80);
const appliesTo = z.enum(["everyone", "selected", "none"]);
export const createFundSchema = z
  .object({
    name: fundName,
    per_person_amount: fundAmountSchema.nullable().optional(),
    applies_to: appliesTo,
    in_summary: z.boolean().default(true),
    sort_order: z.number().int().min(-100000).max(100000).default(0),
    due_at: z.iso.datetime().nullable().optional(),
    status: z.enum(["open", "closed"]).default("open"),
  })
  .strict();
export const updateFundSchema = z
  .object({
    name: fundName.optional(),
    per_person_amount: fundAmountSchema.nullable().optional(),
    applies_to: appliesTo.optional(),
    in_summary: z.boolean().optional(),
    sort_order: z.number().int().min(-100000).max(100000).optional(),
    due_at: z.iso.datetime().nullable().optional(),
    status: z.enum(["open", "closed"]).optional(),
    expected_version: z.number().int().positive(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).some((k) => k !== "expected_version"),
    "A change is required",
  );
export const fundMembersSchema = z
  .object({
    member_ids: z.array(z.uuid()).max(500),
    expected_version: z.number().int().positive(),
  })
  .strict();

type FundRow = Prisma.FundGetPayload<{
  include: { members: { select: { memberId: true } } };
}>;
const toInput = (f: FundRow): FundInput => ({
  id: f.id,
  name: f.name,
  perPersonAmount: f.perPersonAmount,
  appliesTo: f.appliesTo as AppliesTo,
  inSummary: f.inSummary,
  sortOrder: f.sortOrder,
  dueAt: f.dueAt,
  status: f.status as "open" | "closed",
  version: f.version,
  selectedMemberIds: f.members.map((m) => m.memberId),
});

/** Loads everything the Excel-style tables need inside one snapshot and computes them. */
export async function loadFundTable(tx: Tx): Promise<FundTableX> {
  const [funds, roster, deposits, expenses, extensions, ownMoney] =
    await Promise.all([
      tx.fund.findMany({
        include: { members: { select: { memberId: true } } },
      }),
      tx.member.findMany({ select: { id: true, name: true } }),
      tx.transaction.groupBy({
        by: ["fundId", "memberId"],
        where: { kind: "deposit", status: "active", memberId: { not: null } },
        _sum: { amount: true },
      }),
      tx.transaction.groupBy({
        by: ["fundId"],
        where: { kind: "expense", status: "active" },
        _sum: { amount: true },
      }),
      tx.extensionRequest.findMany({
        select: {
          memberId: true,
          fundId: true,
          status: true,
          requestedDate: true,
          createdAt: true,
        },
      }),
      tx.expensePayer.findMany({
        where: { transaction: { status: "active" } },
        select: { amount: true, transaction: { select: { fundId: true } } },
      }),
    ]);
  // A fund spends only what members did not pay with their own money.
  const own = new Map<string | null, Prisma.Decimal>();
  for (const p of ownMoney) {
    const fundId = p.transaction.fundId;
    own.set(fundId, (own.get(fundId) ?? new Prisma.Decimal(0)).plus(p.amount));
  }
  const table = computeFundTable({
    funds: funds.map(toInput),
    roster,
    deposits: deposits.map((d) => ({
      fundId: d.fundId,
      memberId: d.memberId as string,
      amount: d._sum.amount ?? new Prisma.Decimal(0),
    })),
    expenses: expenses.map((e) => ({
      fundId: e.fundId,
      amount: (e._sum.amount ?? new Prisma.Decimal(0)).minus(
        own.get(e.fundId) ?? 0,
      ),
    })),
  });
  const byKey = new Map<string, typeof extensions>();
  for (const r of extensions) {
    const k = `${r.memberId}:${r.fundId}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  const dueOf = new Map(funds.map((f) => [f.id, f.dueAt]));
  return {
    ...table,
    people: table.people.map((p) => {
      const effective: Record<string, string | null> = {};
      const status: Record<string, ExtensionStatus | null> = {};
      for (const f of table.funds) {
        const mine = byKey.get(`${p.member_id}:${f.id}`) ?? [];
        status[f.id] = extensionStatusOf(
          mine.map((r) => ({
            status: r.status as ExtensionStatus,
            createdAt: r.createdAt,
          })),
        );
        effective[f.id] =
          p.owed[f.id] === null
            ? null
            : effectiveDueAt(
                dueOf.get(f.id) ?? null,
                mine
                  .filter((r) => r.status === "approved")
                  .map((r) => r.requestedDate.toISOString().slice(0, 10)),
              );
      }
      return { ...p, effective_due_at: effective, extension_status: status };
    }),
  };
}

export async function fundDetail(tx: Tx, id: string) {
  const t = await loadFundTable(tx);
  const fund = t.funds.find((f) => f.id === id);
  if (!fund) throw AppError.notFound();
  const people = t.people
    .filter((p) => p.owed[id] !== null && p.owed[id] !== undefined)
    .map((p) => ({
      ...p,
      owed: { [id]: p.owed[id] },
      paid: { [id]: p.paid[id] },
      effective_due_at: { [id]: p.effective_due_at[id] },
      extension_status: { [id]: p.extension_status[id] },
    }));
  return { fund, people };
}

export async function memberDues(tx: Tx, memberId: string | null) {
  if (!memberId) return { rows: [], still_owed: "0.00" };
  const t = await loadFundTable(tx);
  const me = t.people.find((p) => p.member_id === memberId);
  if (!me) return { rows: [], still_owed: "0.00" };
  const rows = t.funds
    .filter((f) => {
      const o = me.owed[f.id];
      return o !== null && o !== undefined && o !== "0.00";
    })
    .map((f) => ({
      fund_id: f.id,
      fund_name: f.name,
      owed: me.owed[f.id] as string,
      due_at: f.due_at,
      effective_due_at: me.effective_due_at[f.id],
      extension_status: me.extension_status[f.id],
    }));
  return { rows, still_owed: me.still_owed };
}

export const fundAuditView = (f: {
  name: string;
  perPersonAmount: Prisma.Decimal | null;
  appliesTo: string;
  inSummary: boolean;
  sortOrder: number;
  dueAt: Date | null;
  status: string;
  version: number;
}): Prisma.InputJsonObject => ({
  name: f.name,
  per_person_amount: f.perPersonAmount?.toFixed(2) ?? null,
  applies_to: f.appliesTo,
  in_summary: f.inSummary,
  sort_order: f.sortOrder,
  due_at: f.dueAt?.toISOString() ?? null,
  status: f.status,
  version: f.version,
});
async function view(tx: Tx, id: string) {
  return (await fundDetail(tx, id)).fund;
}
async function assertNameFree(tx: Tx, name: string, exceptId?: string) {
  const clash = await tx.fund.findUnique({ where: { name } });
  if (clash && clash.id !== exceptId)
    throw AppError.conflict("FUND_NAME_TAKEN", "A fund with this name exists.");
}

export async function createFund(
  sessionId: string,
  input: z.infer<typeof createFundSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    await assertNameFree(tx, input.name);
    const row = await tx.fund.create({
      data: {
        id: randomUUID(),
        name: input.name,
        perPersonAmount:
          input.per_person_amount == null
            ? null
            : new Prisma.Decimal(input.per_person_amount),
        appliesTo: input.applies_to,
        inSummary: input.in_summary,
        sortOrder: input.sort_order,
        dueAt: input.due_at ? new Date(input.due_at) : null,
        status: input.status,
        createdBy: a.user.id,
      },
    });
    await audit(
      tx,
      a.user,
      "fund.create",
      "fund",
      row.id,
      requestId,
      undefined,
      fundAuditView(row),
    );
    return view(tx, row.id);
  });
}

export async function updateFund(
  sessionId: string,
  id: string,
  input: z.infer<typeof updateFundSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const old = await tx.fund.findUnique({ where: { id } });
    if (!old) throw AppError.notFound();
    if (old.version !== input.expected_version)
      throw AppError.conflict("STALE_VERSION", "Fund changed. Please reload.");
    if (input.name !== undefined) await assertNameFree(tx, input.name, id);
    const row = await tx.fund.update({
      where: { id },
      data: {
        name: input.name,
        perPersonAmount:
          input.per_person_amount === undefined
            ? undefined
            : input.per_person_amount === null
              ? null
              : new Prisma.Decimal(input.per_person_amount),
        appliesTo: input.applies_to,
        inSummary: input.in_summary,
        sortOrder: input.sort_order,
        dueAt:
          input.due_at === undefined
            ? undefined
            : input.due_at === null
              ? null
              : new Date(input.due_at),
        status: input.status,
        version: { increment: 1 },
      },
    });
    await audit(
      tx,
      a.user,
      "fund.update",
      "fund",
      id,
      requestId,
      fundAuditView(old),
      fundAuditView(row),
    );
    return view(tx, id);
  });
}

export async function replaceFundMembers(
  sessionId: string,
  id: string,
  input: z.infer<typeof fundMembersSchema>,
  requestId: string,
) {
  const wanted = [...new Set(input.member_ids)].sort();
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "admin");
    const fund = await tx.fund.findUnique({
      where: { id },
      include: { members: { select: { memberId: true } } },
    });
    if (!fund) throw AppError.notFound();
    if (fund.version !== input.expected_version)
      throw AppError.conflict("STALE_VERSION", "Fund changed. Please reload.");
    if (fund.appliesTo !== "selected")
      throw AppError.conflict(
        "FUND_NOT_SELECTIVE",
        "Only funds that apply to selected people have a member list.",
      );
    const found = await tx.member.count({ where: { id: { in: wanted } } });
    if (found !== wanted.length) throw AppError.notFound();
    const before = fund.members.map((m) => m.memberId).sort();
    await tx.fund.update({
      where: { id },
      data: { version: { increment: 1 } },
    });
    await tx.fundMember.deleteMany({ where: { fundId: id } });
    if (wanted.length)
      await tx.fundMember.createMany({
        data: wanted.map((memberId) => ({ fundId: id, memberId })),
      });
    await audit(
      tx,
      a.user,
      "fund.members.update",
      "fund",
      id,
      requestId,
      { member_ids: before, version: fund.version },
      { member_ids: wanted, version: fund.version + 1 },
    );
    return view(tx, id);
  });
}

/** Rejects unknown funds, and closed ones unless `allowClosedId` is the fund being corrected. */
export async function assertFundUsable(
  tx: Tx,
  fundId: string | null | undefined,
  allowClosedId?: string | null,
) {
  if (!fundId) return null;
  const fund = await tx.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw AppError.notFound();
  if (fund.status === "closed" && fund.id !== allowClosedId)
    throw AppError.conflict(
      "FUND_CLOSED",
      "This fund is closed to new entries.",
    );
  return fund;
}
