import "server-only";
import { Prisma } from "../../generated/prisma/client";
import { TEAM_SIZE } from "../../lib/team";
import type { Tx } from "../db/mutation";
import { AppError } from "../errors/app-error";
import { seatOrder } from "./expense-money";
import { memberBalance, share } from "./split-math";

/** Member balances against the team fund, computed from active transactions only. */

type D = Prisma.Decimal;
const ZERO = () => new Prisma.Decimal(0);
const add = (map: Map<string, D>, key: string, value: D) =>
  map.set(key, (map.get(key) ?? ZERO()).plus(value));
const total = (values: Iterable<D>) =>
  [...values].reduce((sum, v) => sum.plus(v), ZERO());

async function loadBalances(tx: Tx) {
  const active = { transaction: { status: "active" } };
  const [roster, deposited, expenses, splits, payers] = await Promise.all([
    tx.member.findMany({
      select: { id: true, name: true, group: { select: { name: true } } },
      orderBy: seatOrder,
    }),
    tx.transaction.groupBy({
      by: ["memberId"],
      where: { kind: "deposit", status: "active" },
      _sum: { amount: true },
    }),
    tx.transaction.findMany({
      where: { kind: "expense", status: "active" },
      select: {
        id: true,
        title: true,
        amount: true,
        businessDate: true,
        createdAt: true,
      },
      orderBy: [
        { businessDate: "desc" },
        { createdAt: "desc" },
        { id: "desc" },
      ],
    }),
    tx.expenseSplit.findMany({
      where: active,
      include: { members: { select: { memberId: true, seat: true } } },
    }),
    tx.expensePayer.findMany({ where: active }),
  ]);
  const deposits = new Map<string, D>();
  for (const row of deposited)
    if (row.memberId) add(deposits, row.memberId, row._sum.amount ?? ZERO());
  const splitOf = new Map(splits.map((s) => [s.transactionId, s]));
  const ownMoney = new Map<string, D>();
  const paidBy = new Map<string, Map<string, D>>();
  for (const p of payers) {
    add(ownMoney, p.memberId, p.amount);
    const rows = paidBy.get(p.transactionId) ?? new Map<string, D>();
    paidBy.set(p.transactionId, add(rows, p.memberId, p.amount));
  }
  const shares = new Map<string, D>();
  let waiting = ZERO();
  const purchases = expenses.map((e) => {
    const split = splitOf.get(e.id);
    const mine = new Map<string, D>();
    if (!split || split.kind === "everyone") {
      // No row is an expense recorded before splits existed.
      const divisor = split?.divisor ?? TEAM_SIZE;
      for (let seat = 0; seat < divisor; seat++) {
        const part = share(e.amount, divisor, seat);
        // Seats past the roster belong to members who have not joined yet.
        if (seat < roster.length) add(mine, roster[seat].id, part);
        else waiting = waiting.plus(part);
      }
    } else
      for (const m of split.members)
        add(mine, m.memberId, share(e.amount, split.divisor, m.seat));
    for (const [id, part] of mine) add(shares, id, part);
    return {
      id: e.id,
      title: e.title ?? "Expense",
      date: e.businessDate.toISOString().slice(0, 10),
      cost: e.amount,
      shares: mine,
      paid: paidBy.get(e.id) ?? new Map<string, D>(),
    };
  });
  const of = (id: string) => {
    const d = deposits.get(id) ?? ZERO();
    const own = ownMoney.get(id) ?? ZERO();
    const owes = shares.get(id) ?? ZERO();
    return {
      balance: memberBalance(d, own, owes),
      deposits: d,
      own_money: own,
      shares: owes,
    };
  };
  const cash = total(deposits.values()).minus(
    total(expenses.map((e) => e.amount)).minus(total(ownMoney.values())),
  );
  return { roster, purchases, waiting, of, cash };
}

const money = (v: ReturnType<Awaited<ReturnType<typeof loadBalances>>["of"]>) =>
  ({
    balance: v.balance.toFixed(2),
    deposits: v.deposits.toFixed(2),
    own_money: v.own_money.toFixed(2),
    shares: v.shares.toFixed(2),
  }) as const;

/** The signed-in member's own figures. Nothing about anyone else is returned. */
export async function myBalance(
  tx: Tx,
  memberId: string | null,
  page: number,
  pageSize: number,
) {
  if (!memberId) throw AppError.forbidden();
  const data = await loadBalances(tx);
  const mine = data.purchases.flatMap((p) => {
    const owed = p.shares.get(memberId) ?? ZERO();
    const paid = p.paid.get(memberId) ?? ZERO();
    return owed.isZero() && paid.isZero()
      ? []
      : [
          {
            id: p.id,
            title: p.title,
            business_date: p.date,
            cost: p.cost.toFixed(2),
            my_share: owed.toFixed(2),
            my_paid: paid.toFixed(2),
          },
        ];
  });
  return {
    ...money(data.of(memberId)),
    purchases: {
      items: mine.slice((page - 1) * pageSize, page * pageSize),
      total: mine.length,
      page,
      page_size: pageSize,
    },
  };
}

/** Super admin only: every member, the totals and the unfilled seats. */
export async function allBalances(tx: Tx) {
  const data = await loadBalances(tx);
  const rows = data.roster.map((m) => ({ m, v: data.of(m.id) }));
  return {
    members: rows
      .map(({ m, v }) => ({
        member_id: m.id,
        name: m.name,
        group_name: m.group.name,
        ...money(v),
      }))
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) ||
          a.member_id.localeCompare(b.member_id),
      ),
    totals: money({
      balance: total(rows.map((r) => r.v.balance)),
      deposits: total(rows.map((r) => r.v.deposits)),
      own_money: total(rows.map((r) => r.v.own_money)),
      shares: total(rows.map((r) => r.v.shares)),
    }),
    waiting: {
      count: Math.max(0, TEAM_SIZE - data.roster.length),
      shares: data.waiting.toFixed(2),
    },
    team_fund_cash: data.cash.toFixed(2),
  };
}

/** Text cells are guarded against spreadsheet formulas; money cells stay numbers. */
const textCell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function balancesCsv(view: Awaited<ReturnType<typeof allBalances>>) {
  const head = "Name,Group,Deposits,Own money paid,Shares,Balance";
  const rows = view.members.map((m) =>
    [
      textCell(m.name),
      textCell(m.group_name),
      m.deposits,
      m.own_money,
      m.shares,
      m.balance,
    ].join(","),
  );
  const t = view.totals;
  return (
    "﻿" +
    [
      head,
      ...rows,
      `TOTAL,,${t.deposits},${t.own_money},${t.shares},${t.balance}`,
      `Not joined yet (${view.waiting.count}),,,,${view.waiting.shares},`,
    ].join("\r\n") +
    "\r\n"
  );
}
