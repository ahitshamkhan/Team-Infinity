import "server-only";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { mutate, type Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { versionSchema } from "../http";
import { amountSchema, payersSchema, seatOrder } from "./expense-money";
import { assertNotFutureDate, dateSchema } from "./finance";
import {
  canDecide,
  groupVisibility,
  leads,
  looksAfter,
  type Viewer,
} from "./group-access";
import { audit, authority } from "./identity";
import { memberBalance, share } from "./split-math";

/**
 * A group's own money. These records never touch the transactions table, the team
 * fund or member balances against the team fund. Audit data holds only the record
 * id, status and version: no amounts, titles or notes.
 */

const memberIds = z
  .array(z.uuid())
  .min(1)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, "Members must be unique");
const common = {
  title: z.string().trim().min(1).max(160),
  amount: amountSchema,
  business_date: dateSchema,
  note: z.string().trim().max(1000).default(""),
};
const deposit = z
  .object({ kind: z.literal("deposit"), member_id: z.uuid(), ...common })
  .strict();
const purchase = z
  .object({
    kind: z.literal("purchase"),
    paid_by: payersSchema.default([]),
    split: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("everyone") }).strict(),
        z
          .object({ kind: z.literal("members"), member_ids: memberIds })
          .strict(),
      ])
      .default({ kind: "everyone" }),
    ...common,
  })
  .strict();
export const createRecordSchema = z.discriminatedUnion("kind", [
  deposit.extend({ replaces_id: z.uuid().optional() }),
  purchase.extend({ replaces_id: z.uuid().optional() }),
]);
export const editRecordSchema = z.discriminatedUnion("kind", [
  deposit.extend({ expected_version: versionSchema }),
  purchase.extend({ expected_version: versionSchema }),
]);
export const cancelRecordSchema = z
  .object({ expected_version: versionSchema })
  .strict();
const reason = z.string().trim().min(5).max(500);
export const decideRecordSchema = z
  .object({
    expected_version: versionSchema,
    decision: z.enum(["approve", "reject"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => v.decision === "approve" || (v.note?.length ?? 0) >= 5, {
    message: "Give a reason of at least five characters.",
    path: ["note"],
  });
export const voidRecordSchema = z
  .object({ expected_version: versionSchema, reason })
  .strict();
export const approvalsQuerySchema = z
  .object({
    view: z.enum(["pending", "history"]).default("pending"),
    page: z.coerce.number().int().min(1).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

type Status =
  "pending" | "approved" | "rejected" | "cancelled" | "replaced" | "voided";
type D = Prisma.Decimal;
const ZERO = () => new Prisma.Decimal(0);

const include = {
  group: true,
  member: { select: { name: true } },
  creator: { select: { name: true } },
  decider: { select: { name: true } },
  payers: { include: { member: { select: { name: true } } } },
  shares: { include: { member: { select: { name: true } } } },
  changes: { select: { id: true, status: true } },
} satisfies Prisma.GroupRecordInclude;
type Record_ = Prisma.GroupRecordGetPayload<{ include: typeof include }>;

const shareOf = (r: Record_, seat: number) =>
  share(r.amount, r.shares.length, seat);

/** What the viewer may see and do. Callers check visibility first. */
function view(a: Viewer, r: Record_) {
  const status = r.status as Status;
  const lead = leads(a, r.group);
  const pendingChange = r.changes.find((c) => c.status === "pending");
  const decides = canDecide(a, r.group, r);
  return {
    id: r.id,
    group_id: r.groupId,
    group_name: r.group.name,
    kind: r.kind as "deposit" | "purchase",
    member_id: r.memberId,
    member_name: r.member?.name ?? null,
    title: r.title,
    amount: r.amount.toFixed(2),
    business_date: r.businessDate.toISOString().slice(0, 10),
    note: r.note,
    status,
    version: r.version,
    created_at: r.createdAt.toISOString(),
    created_by_name: r.creator.name,
    decided_by_name: r.decider?.name ?? null,
    decided_at: r.decidedAt?.toISOString() ?? null,
    decision_note: r.decisionNote,
    replaces_id: r.replacesId,
    pending_change_id: pendingChange?.id ?? null,
    paid_by: r.payers.map((p) => ({
      member_id: p.memberId,
      name: p.member.name,
      amount: p.amount.toFixed(2),
    })),
    shares: [...r.shares]
      .sort((x, y) => x.seat - y.seat)
      .map((s) => ({
        member_id: s.memberId,
        name: s.member.name,
        share: shareOf(r, s.seat).toFixed(2),
      })),
    can_edit: lead && (status === "pending" || status === "rejected"),
    can_cancel: lead && status === "pending",
    can_request_change: lead && status === "approved" && !pendingChange,
    can_decide: status === "pending" && decides,
    can_void: status === "approved" && decides,
  };
}
export type GroupRecordResult = ReturnType<typeof view>;

type MoneyRow = {
  kind: string;
  amount: D;
  payers: { amount: D }[];
};
/** Approved deposits minus the part of approved purchases that the group paid. */
export function groupMoney(approved: MoneyRow[]) {
  return approved.reduce(
    (money, r) =>
      r.kind === "deposit"
        ? money.plus(r.amount)
        : money.minus(
            r.payers.reduce((part, p) => part.minus(p.amount), r.amount),
          ),
    ZERO(),
  );
}
/** Refuses a change that would leave the group with less than nothing. */
async function assertGroupMoney(
  tx: Tx,
  groupId: string,
  removed: (string | null)[],
  added?: MoneyRow,
) {
  const approved = await tx.groupRecord.findMany({
    where: { groupId, status: "approved" },
    include: { payers: true },
  });
  const after = [
    ...approved.filter((r) => !removed.includes(r.id)),
    ...(added ? [added] : []),
  ];
  if (groupMoney(after).lt(0))
    throw AppError.conflict(
      "GROUP_MONEY_NEGATIVE",
      "The group does not have enough money for this. Approve a deposit first.",
    );
}

/** Money, balances and records of one group, for people allowed to see it. */
export async function groupRecordsView(tx: Tx, a: Viewer, groupId: string) {
  const group = await tx.group.findUnique({ where: { id: groupId } });
  if (!group) throw AppError.notFound();
  if (!(await groupVisibility(tx, a))(groupId)) throw AppError.forbidden();
  const [members, records] = await Promise.all([
    tx.member.findMany({
      where: { groupId },
      select: { id: true, name: true },
      orderBy: seatOrder,
    }),
    tx.groupRecord.findMany({
      where: { groupId },
      include,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);
  const people = new Map<
    string,
    { name: string; deposits: D; own: D; shares: D }
  >();
  const person = (id: string, name: string) => {
    let row = people.get(id);
    if (!row)
      people.set(
        id,
        (row = { name, deposits: ZERO(), own: ZERO(), shares: ZERO() }),
      );
    return row;
  };
  for (const m of members) person(m.id, m.name);
  const approved = records.filter((r) => r.status === "approved");
  for (const r of approved) {
    if (r.memberId && r.member) {
      const row = person(r.memberId, r.member.name);
      row.deposits = row.deposits.plus(r.amount);
    }
    for (const p of r.payers) {
      const row = person(p.memberId, p.member.name);
      row.own = row.own.plus(p.amount);
    }
    for (const s of r.shares) {
      const row = person(s.memberId, s.member.name);
      row.shares = row.shares.plus(shareOf(r, s.seat));
    }
  }
  const current = new Set(members.map((m) => m.id));
  return {
    group_id: groupId,
    money: groupMoney(approved).toFixed(2),
    can_add: leads(a, group),
    members,
    balances: [...people]
      .map(([id, p]) => ({
        member_id: id,
        name: p.name,
        current: current.has(id),
        deposits: p.deposits.toFixed(2),
        own_money: p.own.toFixed(2),
        shares: p.shares.toFixed(2),
        balance: memberBalance(p.deposits, p.own, p.shares).toFixed(2),
      }))
      .sort(
        (x, y) =>
          x.name.localeCompare(y.name) ||
          x.member_id.localeCompare(y.member_id),
      ),
    records: records.map((r) => view(a, r)),
  };
}

async function load(tx: Tx, id: string) {
  const record = await tx.groupRecord.findUnique({ where: { id }, include });
  if (!record) throw AppError.notFound();
  return record;
}
/** One record by id. A record of a group you may not see is refused. */
export async function groupRecordView(tx: Tx, a: Viewer, id: string) {
  const record = await load(tx, id);
  if (!(await groupVisibility(tx, a))(record.groupId))
    throw AppError.forbidden();
  return view(a, record);
}

/** Waiting and past records in the caller's approval scope. */
export async function approvalsView(
  tx: Tx,
  a: Viewer,
  q: z.infer<typeof approvalsQuerySchema>,
) {
  if (!a.isAdmin && !a.isGroupAdmin) throw AppError.forbidden();
  const groups = await tx.group.findMany({
    select: { id: true, adminSlot: true },
  });
  const scope = groups
    .filter((g) => a.isAdmin || looksAfter(a, g))
    .map((g) => g.id);
  const where: Prisma.GroupRecordWhereInput = {
    groupId: { in: scope },
    status: q.view === "pending" ? "pending" : { not: "pending" },
  };
  const [rows, total] = await Promise.all([
    tx.groupRecord.findMany({
      where,
      include,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (q.page - 1) * q.page_size,
      take: q.page_size,
    }),
    tx.groupRecord.count({ where }),
  ]);
  return {
    items: rows.map((r) => view(a, r)),
    total,
    page: q.page,
    page_size: q.page_size,
  };
}

type Content = z.infer<typeof createRecordSchema>;
/** Checks the people named and returns the rows to save. All must be in the group. */
async function parts(tx: Tx, groupId: string, input: Content) {
  assertNotFutureDate(input.business_date, "business_date");
  const members = await tx.member.findMany({
    where: { groupId },
    select: { id: true },
    orderBy: seatOrder,
  });
  const inGroup = new Set(members.map((m) => m.id));
  const outside = () =>
    AppError.validation(
      { _root: ["Everyone named must be a member of this group."] },
      "Everyone named must be a member of this group.",
    );
  const data = {
    title: input.title,
    amount: new Prisma.Decimal(input.amount),
    businessDate: new Date(`${input.business_date}T00:00:00Z`),
    note: input.note,
    memberId: input.kind === "deposit" ? input.member_id : null,
  };
  if (input.kind === "deposit") {
    if (!inGroup.has(input.member_id)) throw outside();
    return { data, payers: [], shares: [] };
  }
  const chosen =
    input.split.kind === "everyone" ? null : input.split.member_ids;
  if (
    chosen?.some((id) => !inGroup.has(id)) ||
    input.paid_by.some((p) => !inGroup.has(p.member_id))
  )
    throw outside();
  const payers = input.paid_by.map((p) => ({
    memberId: p.member_id,
    amount: new Prisma.Decimal(p.amount),
  }));
  if (payers.reduce((sum, p) => sum.plus(p.amount), ZERO()).gt(data.amount))
    throw AppError.validation(
      { paid_by: ["Own money cannot be more than the amount."] },
      "Own money cannot be more than the amount.",
    );
  const shares = members
    .filter((m) => !chosen || chosen.includes(m.id))
    .map((m, seat) => ({ memberId: m.id, seat }));
  return { data, payers, shares };
}
type Parts = Awaited<ReturnType<typeof parts>>;
async function saveParts(tx: Tx, recordId: string, p: Parts) {
  if (p.payers.length)
    await tx.groupRecordPayer.createMany({
      data: p.payers.map((row) => ({ recordId, ...row })),
    });
  if (p.shares.length)
    await tx.groupRecordShare.createMany({
      data: p.shares.map((row) => ({ recordId, ...row })),
    });
}

/** Is this stored record exactly what the repeated request asked for? */
function sameRequest(r: Record_, input: Content) {
  const sorted = (rows: string[]) => [...rows].sort().join();
  const same =
    r.kind === input.kind &&
    r.title === input.title &&
    r.amount.toFixed(2) === input.amount &&
    r.businessDate.toISOString().slice(0, 10) === input.business_date &&
    r.note === input.note &&
    (r.replacesId ?? undefined) === input.replaces_id;
  if (!same) return false;
  if (input.kind === "deposit") return r.memberId === input.member_id;
  return (
    sorted(r.payers.map((p) => `${p.memberId}:${p.amount.toFixed(2)}`)) ===
      sorted(input.paid_by.map((p) => `${p.member_id}:${p.amount}`)) &&
    (input.split.kind === "everyone" ||
      sorted(r.shares.map((s) => s.memberId)) ===
        sorted(input.split.member_ids))
  );
}

const trace = (r: { id: string; status: string; version: number }) => ({
  id: r.id,
  status: r.status,
  version: r.version,
});
/** What the after-save mail and notification need. No amounts. */
export interface RecordEvent {
  id: string;
  version: number;
  status: Status;
  groupId: string;
  createdBy: string;
}
const event = (r: Record_): RecordEvent => ({
  id: r.id,
  version: r.version,
  status: r.status as Status,
  groupId: r.groupId,
  createdBy: r.createdBy,
});

/** A new pending record. The idempotency key is the record id. */
export async function createRecord(
  sessionId: string,
  groupId: string,
  key: string,
  input: Content,
  requestId: string,
) {
  return mutate(async (tx) => {
    const a = await authority(tx, sessionId, "member");
    const group = await tx.group.findUnique({ where: { id: groupId } });
    if (!group) throw AppError.notFound();
    if (!leads(a, group)) throw AppError.forbidden();
    const existing = await tx.groupRecord.findUnique({
      where: { id: key },
      include,
    });
    if (existing) {
      if (
        existing.groupId !== groupId ||
        existing.createdBy !== a.user.id ||
        !sameRequest(existing, input)
      )
        throw AppError.conflict(
          "IDEMPOTENCY_CONFLICT",
          "This request was already saved with different content. Reload the page.",
        );
      return { view: view(a, existing), event: null };
    }
    if (input.replaces_id) {
      const original = await load(tx, input.replaces_id);
      // A record of another group is refused like any other record you cannot change.
      if (original.groupId !== groupId) throw AppError.forbidden();
      if (original.status !== "approved" || original.kind !== input.kind)
        throw AppError.conflict(
          "INVALID_TRANSITION",
          "Only an approved record of the same type can be changed.",
        );
      if (original.changes.some((c) => c.status === "pending"))
        throw AppError.conflict(
          "CHANGE_PENDING",
          "A change to this record is already waiting.",
        );
    }
    const p = await parts(tx, groupId, input);
    await tx.groupRecord.create({
      data: {
        id: key,
        groupId,
        kind: input.kind,
        status: "pending",
        createdBy: a.user.id,
        replacesId: input.replaces_id ?? null,
        ...p.data,
      },
    });
    await saveParts(tx, key, p);
    const saved = await load(tx, key);
    await audit(
      tx,
      a.user,
      "group_record.create",
      "group_record",
      key,
      requestId,
      undefined,
      trace(saved),
    );
    return { view: view(a, saved), event: event(saved) };
  });
}

/** Loads a record for a change: visible to the caller, and not stale. */
async function locked(
  tx: Tx,
  sessionId: string,
  id: string,
  expectedVersion: number,
  allowed: (a: Viewer, record: Record_) => boolean,
) {
  const a = await authority(tx, sessionId, "member");
  const record = await load(tx, id);
  if (!(await groupVisibility(tx, a))(record.groupId) || !allowed(a, record))
    throw AppError.forbidden();
  if (record.version !== expectedVersion)
    throw AppError.conflict(
      "STALE_VERSION",
      "This record changed. Please reload.",
    );
  return { a, record };
}
const needs = (record: Record_, ...statuses: Status[]) => {
  if (!statuses.includes(record.status as Status))
    throw AppError.conflict(
      "INVALID_TRANSITION",
      `This record is ${record.status}.`,
    );
};
const byLead = (a: Viewer, r: Record_) => leads(a, r.group);
const byApprover = (a: Viewer, r: Record_) => canDecide(a, r.group, r);

/** The team lead edits a pending record, or sends a rejected one again. */
export async function editRecord(
  sessionId: string,
  id: string,
  input: z.infer<typeof editRecordSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const { a, record } = await locked(
      tx,
      sessionId,
      id,
      input.expected_version,
      byLead,
    );
    needs(record, "pending", "rejected");
    if (input.kind !== record.kind)
      throw AppError.conflict(
        "INVALID_TRANSITION",
        "The type of a record cannot change.",
      );
    if (record.replacesId) {
      const original = await load(tx, record.replacesId);
      if (
        original.status !== "approved" ||
        original.changes.some((c) => c.status === "pending" && c.id !== id)
      )
        throw AppError.conflict(
          "CHANGE_PENDING",
          "The record this changes can no longer take this change.",
        );
    }
    const p = await parts(tx, record.groupId, input);
    await tx.groupRecordPayer.deleteMany({ where: { recordId: id } });
    await tx.groupRecordShare.deleteMany({ where: { recordId: id } });
    await tx.groupRecord.update({
      where: { id },
      data: {
        ...p.data,
        status: "pending",
        // Whoever last sent it can never be the one who approves it.
        createdBy: a.user.id,
        decidedBy: null,
        decidedAt: null,
        decisionNote: null,
        version: { increment: 1 },
      },
    });
    await saveParts(tx, id, p);
    const saved = await load(tx, id);
    await audit(
      tx,
      a.user,
      record.status === "rejected"
        ? "group_record.resubmit"
        : "group_record.edit",
      "group_record",
      id,
      requestId,
      trace(record),
      trace(saved),
    );
    return {
      view: view(a, saved),
      // The approver hears again only when a rejected record comes back.
      event: record.status === "rejected" ? event(saved) : null,
    };
  });
}

async function setStatus(
  tx: Tx,
  a: Awaited<ReturnType<typeof authority>>,
  record: Record_,
  data: Prisma.GroupRecordUncheckedUpdateInput,
  operation: string,
  requestId: string,
) {
  await tx.groupRecord.update({
    where: { id: record.id },
    data: { ...data, version: { increment: 1 } },
  });
  const saved = await load(tx, record.id);
  await audit(
    tx,
    a.user,
    operation,
    "group_record",
    record.id,
    requestId,
    trace(record),
    trace(saved),
  );
  return saved;
}

export async function cancelRecord(
  sessionId: string,
  id: string,
  input: z.infer<typeof cancelRecordSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const { a, record } = await locked(
      tx,
      sessionId,
      id,
      input.expected_version,
      byLead,
    );
    needs(record, "pending");
    const saved = await setStatus(
      tx,
      a,
      record,
      { status: "cancelled" },
      "group_record.cancel",
      requestId,
    );
    return { view: view(a, saved), event: null };
  });
}

export async function decideRecord(
  sessionId: string,
  id: string,
  input: z.infer<typeof decideRecordSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const { a, record } = await locked(
      tx,
      sessionId,
      id,
      input.expected_version,
      byApprover,
    );
    needs(record, "pending");
    const approve = input.decision === "approve";
    if (approve) {
      const original = record.replacesId
        ? await load(tx, record.replacesId)
        : null;
      if (original && original.status !== "approved")
        throw AppError.conflict(
          "INVALID_TRANSITION",
          "The record this changes is no longer approved.",
        );
      await assertGroupMoney(tx, record.groupId, [record.replacesId], record);
      if (original)
        await setStatus(
          tx,
          a,
          original,
          { status: "replaced" },
          "group_record.replace",
          requestId,
        );
    }
    const saved = await setStatus(
      tx,
      a,
      record,
      {
        status: approve ? "approved" : "rejected",
        decidedBy: a.user.id,
        decidedAt: new Date(),
        decisionNote: input.note || null,
      },
      approve ? "group_record.approve" : "group_record.reject",
      requestId,
    );
    return { view: view(a, saved), event: event(saved) };
  });
}

export async function voidRecord(
  sessionId: string,
  id: string,
  input: z.infer<typeof voidRecordSchema>,
  requestId: string,
) {
  return mutate(async (tx) => {
    const { a, record } = await locked(
      tx,
      sessionId,
      id,
      input.expected_version,
      byApprover,
    );
    needs(record, "approved");
    await assertGroupMoney(tx, record.groupId, [id]);
    const saved = await setStatus(
      tx,
      a,
      record,
      {
        status: "voided",
        decidedBy: a.user.id,
        decidedAt: new Date(),
        decisionNote: input.reason,
      },
      "group_record.void",
      requestId,
    );
    return { view: view(a, saved), event: event(saved) };
  });
}
