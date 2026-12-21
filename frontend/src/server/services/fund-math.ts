// Pure dues and summary maths for funds. No database, no "server-only": unit tested directly.
// Every rule mirrors the Excel tracker formulas. Money is exact (Prisma.Decimal), never number.
import { Prisma } from "../../generated/prisma/client";

type D = Prisma.Decimal;
const ZERO = () => new Prisma.Decimal(0);
const fmt = (d: D) => d.toFixed(2);
const fmtOrNull = (d: D | null) => (d ? d.toFixed(2) : null);

export type AppliesTo = "everyone" | "selected" | "none";
export interface FundInput {
  id: string;
  name: string;
  perPersonAmount: D | null;
  appliesTo: AppliesTo;
  inSummary: boolean;
  sortOrder: number;
  dueAt: Date | null;
  status: "open" | "closed";
  version: number;
  /** Explicit member list; read only when appliesTo is "selected". */
  selectedMemberIds: string[];
}
export interface RosterMember {
  id: string;
  name: string;
}
export interface DepositSum {
  fundId: string | null;
  memberId: string;
  amount: D;
}
export interface ExpenseSum {
  fundId: string | null;
  amount: D;
}

export interface FundSummaryRow {
  id: string;
  name: string;
  per_person_amount: string | null;
  applies_to: AppliesTo;
  in_summary: boolean;
  sort_order: number;
  due_at: string | null;
  status: "open" | "closed";
  version: number;
  member_count: number;
  member_ids: string[];
  expected_total: string | null;
  collected: string;
  still_to_collect: string | null;
  spent: string;
  balance_left: string;
}
export interface FundPeopleRow {
  member_id: string;
  name: string;
  /** fund id -> owed; null when the member is not part of the fund; "0.00" means paid. */
  owed: Record<string, string | null>;
  /** fund id -> active deposits the member made into that fund. */
  paid: Record<string, string>;
  total_paid: string;
  still_owed: string;
}
export interface FundTotals {
  expected_total: string;
  collected: string;
  still_to_collect: string;
  spent: string;
  balance_left: string;
}
export interface OutsideSummary {
  collected: string;
  spent: string;
  balance_left: string;
}
export interface FundTable {
  funds: FundSummaryRow[];
  totals: FundTotals;
  outside_summary: OutsideSummary;
  people: FundPeopleRow[];
}

export function sortFunds<T extends { sortOrder: number; name: string }>(
  funds: T[],
): T[] {
  return [...funds].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
}

/** Ids of the roster members a fund applies to. */
export function fundMemberIds(
  fund: FundInput,
  roster: RosterMember[],
): string[] {
  if (fund.appliesTo === "everyone") return roster.map((m) => m.id);
  if (fund.appliesTo === "none") return [];
  const rosterIds = new Set(roster.map((m) => m.id));
  return [...new Set(fund.selectedMemberIds)].filter((id) => rosterIds.has(id));
}

/** per-person amount x members; null when no amount is set (or 0) or nobody owes dues. */
export function expectedTotal(
  perPerson: D | null,
  appliesTo: AppliesTo,
  memberCount: number,
): D | null {
  if (appliesTo === "none" || !perPerson || perPerson.lte(0)) return null;
  return perPerson.times(memberCount);
}
export function stillToCollect(expected: D | null, collected: D): D | null {
  if (!expected) return null;
  const left = expected.minus(collected);
  return left.lt(0) ? ZERO() : left;
}
/** Collected minus spent. May be negative. */
export function balanceLeft(collected: D, spent: D): D {
  return collected.minus(spent);
}
/** What one member still owes into a fund: max(0, amount - paid). 0 means paid. */
export function owedAmount(perPerson: D | null, paid: D): D {
  if (!perPerson) return ZERO();
  const left = perPerson.minus(paid);
  return left.lt(0) ? ZERO() : left;
}

export function computeFundTable(input: {
  funds: FundInput[];
  roster: RosterMember[];
  deposits: DepositSum[];
  expenses: ExpenseSum[];
}): FundTable {
  const funds = sortFunds(input.funds);
  const roster = [...input.roster].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const collectedBy = new Map<string | null, D>();
  const paidBy = new Map<string, D>(); // `${fundId}:${memberId}`
  const paidTotal = new Map<string, D>(); // memberId, any fund or none
  for (const d of input.deposits) {
    collectedBy.set(
      d.fundId,
      (collectedBy.get(d.fundId) ?? ZERO()).plus(d.amount),
    );
    paidTotal.set(
      d.memberId,
      (paidTotal.get(d.memberId) ?? ZERO()).plus(d.amount),
    );
    if (d.fundId) {
      const k = `${d.fundId}:${d.memberId}`;
      paidBy.set(k, (paidBy.get(k) ?? ZERO()).plus(d.amount));
    }
  }
  const spentBy = new Map<string | null, D>();
  for (const e of input.expenses)
    spentBy.set(e.fundId, (spentBy.get(e.fundId) ?? ZERO()).plus(e.amount));

  const memberSets = new Map<string, Set<string>>();
  const sums = {
    expected: ZERO(),
    collected: ZERO(),
    left: ZERO(),
    spent: ZERO(),
    balance: ZERO(),
  };
  const out = { collected: ZERO(), spent: ZERO() };
  const rows: FundSummaryRow[] = funds.map((f) => {
    const ids = fundMemberIds(f, input.roster);
    memberSets.set(f.id, new Set(ids));
    const collected = collectedBy.get(f.id) ?? ZERO();
    const spent = spentBy.get(f.id) ?? ZERO();
    const expected = expectedTotal(f.perPersonAmount, f.appliesTo, ids.length);
    const left = stillToCollect(expected, collected);
    const balance = balanceLeft(collected, spent);
    if (f.inSummary) {
      if (expected) sums.expected = sums.expected.plus(expected);
      sums.collected = sums.collected.plus(collected);
      if (left) sums.left = sums.left.plus(left);
      sums.spent = sums.spent.plus(spent);
      sums.balance = sums.balance.plus(balance);
    } else {
      out.collected = out.collected.plus(collected);
      out.spent = out.spent.plus(spent);
    }
    return {
      id: f.id,
      name: f.name,
      per_person_amount: fmtOrNull(f.perPersonAmount),
      applies_to: f.appliesTo,
      in_summary: f.inSummary,
      sort_order: f.sortOrder,
      due_at: f.dueAt?.toISOString() ?? null,
      status: f.status,
      version: f.version,
      member_count: ids.length,
      member_ids: f.appliesTo === "selected" ? ids : [],
      expected_total: fmtOrNull(expected),
      collected: fmt(collected),
      still_to_collect: fmtOrNull(left),
      spent: fmt(spent),
      balance_left: fmt(balance),
    };
  });
  // Transactions with no fund sit outside every summary row.
  out.collected = out.collected.plus(collectedBy.get(null) ?? ZERO());
  out.spent = out.spent.plus(spentBy.get(null) ?? ZERO());
  // A fund id we were not given a row for (should not happen) must not vanish.
  const known = new Set(funds.map((f) => f.id));
  for (const [id, v] of collectedBy)
    if (id && !known.has(id)) out.collected = out.collected.plus(v);
  for (const [id, v] of spentBy)
    if (id && !known.has(id)) out.spent = out.spent.plus(v);

  const people: FundPeopleRow[] = roster.map((m) => {
    const owed: Record<string, string | null> = {};
    const paid: Record<string, string> = {};
    let still = ZERO();
    for (const f of funds) {
      const p = paidBy.get(`${f.id}:${m.id}`) ?? ZERO();
      paid[f.id] = fmt(p);
      if (!memberSets.get(f.id)?.has(m.id)) {
        owed[f.id] = null;
        continue;
      }
      const o = owedAmount(f.perPersonAmount, p);
      owed[f.id] = fmt(o);
      still = still.plus(o);
    }
    return {
      member_id: m.id,
      name: m.name,
      owed,
      paid,
      total_paid: fmt(paidTotal.get(m.id) ?? ZERO()),
      still_owed: fmt(still),
    };
  });

  return {
    funds: rows,
    totals: {
      expected_total: fmt(sums.expected),
      collected: fmt(sums.collected),
      still_to_collect: fmt(sums.left),
      spent: fmt(sums.spent),
      balance_left: fmt(sums.balance),
    },
    outside_summary: {
      collected: fmt(out.collected),
      spent: fmt(out.spent),
      balance_left: fmt(out.collected.minus(out.spent)),
    },
    people,
  };
}

const csvCell = (v: string | number | null) => {
  let s = v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const appliesLabel: Record<AppliesTo, string> = {
  everyone: "Everyone",
  selected: "Selected",
  none: "None",
};
export function summaryCsv(t: FundTable): string {
  const head = [
    "Fund / Collection",
    "Per-person amount",
    "Applies to",
    "Expected total",
    "Collected",
    "Still to collect",
    "Spent",
    "Balance left",
  ];
  const lines = t.funds.map((f) => [
    f.name,
    f.per_person_amount,
    appliesLabel[f.applies_to],
    f.expected_total,
    f.collected,
    f.still_to_collect,
    f.spent,
    f.balance_left,
  ]);
  lines.push([
    "TOTAL",
    null,
    null,
    t.totals.expected_total,
    t.totals.collected,
    t.totals.still_to_collect,
    t.totals.spent,
    t.totals.balance_left,
  ]);
  return toCsv([head, ...lines]);
}
export function peopleCsv(t: FundTable): string {
  const head = [
    "Name",
    ...t.funds.map((f) => f.name),
    "Total Paid",
    "Still Owed",
  ];
  const lines = t.people.map((p) => [
    p.name,
    ...t.funds.map((f) => {
      const o = p.owed[f.id];
      return o === null || o === undefined ? "" : o === "0.00" ? "Paid" : o;
    }),
    p.total_paid,
    p.still_owed,
  ]);
  return toCsv([head, ...lines]);
}
function toCsv(rows: (string | number | null)[][]) {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
