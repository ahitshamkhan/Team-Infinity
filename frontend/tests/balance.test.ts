import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { table, type Row } from "./fake-db";

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("../src/server/db/mutation", () => ({
  mutate: (work: (tx: unknown) => Promise<unknown>) => work(state.db),
}));
vi.mock("../src/server/db/prisma", () => ({ getPrisma: () => state.db }));
vi.stubEnv("DATABASE_URL", "postgresql://unused:unused@localhost/unused");
vi.stubEnv("JWT_SECRET", "j".repeat(32));
vi.stubEnv("CSRF_HMAC_KEY", "c".repeat(32));
vi.stubEnv("RATE_LIMIT_HMAC_KEY", "r".repeat(32));
vi.stubEnv("PUBLIC_ORIGIN", "http://localhost:3000");
vi.stubEnv("COOKIE_SECURE", "false");

import { NextRequest } from "next/server";
import { Prisma } from "../src/generated/prisma/client";
import { parseResponse } from "../src/lib/response-schemas";
import { toErrorView } from "../src/server/errors/app-error";
import { financeApi } from "../src/server/finance-api";
import type { Context } from "../src/server/http";
import { allBalances, balancesCsv } from "../src/server/services/balances";
import { loadFundTable } from "../src/server/services/funds";
import { memberBalance, share } from "../src/server/services/split-math";
import type { Tx } from "../src/server/db/mutation";

const D = (v: string | number) => new Prisma.Decimal(v);
const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));
const groups = [
  { id: randomUUID(), code: "G1", name: "Alpha" },
  { id: randomUUID(), code: "G2", name: "Beta" },
];

function fakeDb() {
  const data = {
    members: [] as Row[],
    users: [] as Row[],
    sessions: [] as Row[],
    admins: [] as Row[],
    transactions: [] as Row[],
    splits: [] as Row[],
    splitMembers: [] as Row[],
    payers: [] as Row[],
    funds: [] as Row[],
    receipts: [] as Row[],
    audits: [] as Row[],
    notifications: [] as Row[],
  };
  const transactionOf = (r: Row) =>
    data.transactions.find((t) => t.id === r.transactionId) ?? null;
  const memberOf = (r: Row) =>
    data.members.find((m) => m.id === r.memberId) ?? null;
  const splitMembers = table(data.splitMembers);
  const db = {
    data,
    $transaction: (work: (tx: unknown) => unknown) => work(state.db),
    member: table(data.members, {
      group: (m) => groups.find((g) => g.id === m.groupId)!,
    }),
    user: table(data.users),
    session: table(data.sessions, {
      user: (s) => ({
        ...data.users.find((u) => u.id === s.userId)!,
        avatar: null,
      }),
    }),
    authorizedAdmin: table(data.admins),
    transaction: table(data.transactions, {}, () => ({
      createdAt: new Date(),
      fundId: null,
      memberId: null,
      memberNameSnapshot: null,
      groupId: null,
      groupCodeSnapshot: null,
      groupNameSnapshot: null,
      expenseCategory: null,
      title: null,
      voidedBy: null,
      voidedAt: null,
      voidReason: null,
      replacesId: null,
    })),
    expenseSplit: table(data.splits, {
      transaction: transactionOf,
      members: (s) =>
        data.splitMembers.filter((m) => m.transactionId === s.transactionId),
    }),
    expenseSplitMember: splitMembers,
    expensePayer: table(data.payers, {
      transaction: transactionOf,
      member: memberOf,
    }),
    fund: table(data.funds, { members: () => [] }),
    extensionRequest: table([]),
    group: table(groups as unknown as Row[]),
    idempotencyRequest: table(data.receipts),
    auditEvent: table(data.audits),
    notification: table(data.notifications),
  };
  return db;
}

type Person = { memberId: string; session: string; name: string };
let db: ReturnType<typeof fakeDb>;
let people: Person[];
let boss: Person;

function join(index: number, groupId = groups[index % 2].id): Person {
  const memberId = randomUUID();
  const userId = randomUUID();
  const session = randomUUID();
  const name = `Person ${String(index).padStart(2, "0")}`;
  const email = `p${index}@example.invalid`;
  db.data.members.push({ id: memberId, name, groupId, createdAt: at(index) });
  db.data.users.push({
    id: userId,
    name,
    emailNormalized: email,
    status: "approved",
    emailVerifiedAt: at(0),
    memberId,
  });
  db.data.sessions.push({
    id: session,
    userId,
    kind: "full",
    revokedAt: null,
    adminOtpAt: null,
    expiresAt: new Date(Date.now() + 3600000),
  });
  return { memberId, session, name };
}

beforeEach(() => {
  db = fakeDb();
  state.db = db;
  people = Array.from({ length: 26 }, (_, i) => join(i));
  boss = people[25];
  db.data.admins.push({
    slot: 1,
    memberId: boss.memberId,
    emailNormalized: "p25@example.invalid",
  });
  db.data.sessions[25].adminOtpAt = at(0);
});

async function call(
  person: Person,
  method: string,
  path: string,
  body?: unknown,
  key: string = randomUUID(),
) {
  const context = {
    request: new NextRequest(`http://localhost:3000/api/v1/${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "idempotency-key": key },
    }),
    requestId: randomUUID(),
    sessionId: person.session,
    ip: "test",
  } as Context;
  try {
    const response = (await financeApi(context, path.split("?")[0]))!;
    const value = response.headers.get("content-type")?.includes("csv")
      ? await response.text()
      : await response.json();
    return { status: response.status, body: value };
  } catch (error) {
    const mapped = toErrorView(error);
    return { status: mapped.status, body: mapped.body as never };
  }
}
/** Every successful response must also pass the client's strict schema. */
async function ok(
  person: Person,
  method: string,
  path: string,
  body?: unknown,
  key?: string,
) {
  const result = await call(person, method, path, body, key);
  expect([200, 201], JSON.stringify(result.body)).toContain(result.status);
  parseResponse(`/${path}`, method, result.body);
  return result.body;
}

const deposit = (person: Person, amount: string) =>
  ok(boss, "POST", "deposits", {
    member_id: person.memberId,
    amount,
    payment_date: "2026-01-02",
    description: "Synthetic",
  });
const expense = (amount: string, extra: object = {}) => ({
  title: "Synthetic purchase",
  amount,
  expense_date: "2026-01-03",
  category: "collective",
  description: "Synthetic",
  ...extra,
});
const paid = (person: Person, amount: string) => ({
  member_id: person.memberId,
  amount,
});
const balanceOf = async (person: Person) =>
  (await ok(person, "GET", "me/balance")).balance as string;
/** Balances minus the unfilled seats' shares must equal the team fund's cash. */
async function assertReconciles() {
  const view = await ok(boss, "GET", "admin/balances");
  const balances = view.members.reduce(
    (s: Prisma.Decimal, m: { balance: string }) => s.plus(m.balance),
    D(0),
  );
  const cash = balances.minus(view.waiting.shares).toFixed(2);
  expect(cash).toBe(view.team_fund_cash);
  const summary = await ok(boss, "GET", "finance/summary");
  expect(summary.collective_balance).toBe(cash);
  return view;
}

describe("split maths", () => {
  it.each([
    ["2600.00", 26],
    ["100.00", 26],
    ["0.01", 26],
    ["999999999999.99", 7],
  ])("shares of %s between %i add up exactly", (amount, divisor) => {
    const shares = Array.from({ length: divisor }, (_, seat) =>
      share(D(amount), divisor, seat),
    );
    expect(shares.reduce((a, b) => a.plus(b), D(0)).toFixed(2)).toBe(amount);
    // Only the first seats get the extra paisa.
    expect(shares[0].minus(shares.at(-1)!).toNumber()).toBeLessThanOrEqual(
      0.01,
    );
  });
  it("gives nothing outside the seats and balances the three parts", () => {
    expect(share(D("100"), 26, 26).toFixed(2)).toBe("0.00");
    expect(memberBalance(D(500), D(1000), D(100)).toFixed(2)).toBe("1400.00");
  });
});

describe("member balances", () => {
  it("2600 between 26 with payers of 1000 and 600", async () => {
    const [a, b, other, depositor] = people;
    await deposit(depositor, "1000.00");
    await ok(
      boss,
      "POST",
      "expenses",
      expense("2600.00", { paid_by: [paid(a, "1000"), paid(b, "600")] }),
    );
    const mine = await ok(a, "GET", "me/balance");
    expect(mine.purchases.items[0]).toMatchObject({
      cost: "2600.00",
      my_share: "100.00",
      my_paid: "1000.00",
    });
    expect(mine.balance).toBe("900.00");
    expect(await balanceOf(b)).toBe("500.00");
    expect(await balanceOf(other)).toBe("-100.00");
    const view = await assertReconciles();
    // Only the part the team fund paid left the fund.
    expect(view.team_fund_cash).toBe("0.00");
    const summary = await ok(boss, "GET", "finance/summary");
    expect(summary.total_expenses).toBe("2600.00");
  });

  it("gives the first seats the extra paisa and adds up", async () => {
    await deposit(people[0], "100.00");
    await ok(boss, "POST", "expenses", expense("100.00"));
    const view = await assertReconciles();
    const shares = view.members.map((m: { shares: string }) => m.shares);
    expect(shares.filter((s: string) => s === "3.85")).toHaveLength(16);
    expect(shares.filter((s: string) => s === "3.84")).toHaveLength(10);
  });

  it("charges a late joiner for old purchases and nobody else changes", async () => {
    db.data.members.splice(20, 5); // seats 20 to 24 are not taken yet
    boss = people[25];
    await deposit(people[0], "5000.00");
    await ok(boss, "POST", "expenses", expense("2600.00"));
    const before = await assertReconciles();
    expect(before.waiting).toEqual({ count: 5, shares: "500.00" });
    const late = join(30);
    expect(await balanceOf(late)).toBe("-100.00");
    const after = await assertReconciles();
    expect(after.waiting).toEqual({ count: 4, shares: "400.00" });
    for (const row of before.members)
      expect(
        after.members.find(
          (m: { member_id: string }) => m.member_id === row.member_id,
        ),
      ).toEqual(row);
  });

  it("treats an expense with no split row as everyone of 26, from the fund", async () => {
    await deposit(people[0], "2600.00");
    db.data.transactions.push({
      id: randomUUID(),
      kind: "expense",
      status: "active",
      amount: D("2600.00"),
      title: "Old",
      businessDate: at(0),
      createdAt: at(0),
      fundId: null,
      memberId: null,
    });
    expect(await balanceOf(people[1])).toBe("-100.00");
    expect((await assertReconciles()).team_fund_cash).toBe("0.00");
  });

  it("divides between a group or chosen members only", async () => {
    const [a, b, c] = people;
    await deposit(a, "3000.00");
    await ok(
      boss,
      "POST",
      "expenses",
      expense("1300.00", { split: { kind: "group", group_id: groups[1].id } }),
    );
    await ok(
      boss,
      "POST",
      "expenses",
      expense("10.00", {
        split: { kind: "members", member_ids: [c.memberId, b.memberId] },
      }),
    );
    expect(await balanceOf(b)).toBe("-105.00"); // group of 13, plus 5.00
    expect(await balanceOf(c)).toBe("-5.00");
    await assertReconciles();
  });

  it("follows a void and a replacement, keeping omitted fields", async () => {
    const [a, b] = people;
    await deposit(b, "5000.00");
    const created = await ok(
      boss,
      "POST",
      "expenses",
      expense("2600.00", {
        paid_by: [paid(a, "1000")],
        split: { kind: "members", member_ids: [a.memberId, b.memberId] },
      }),
    );
    const replaced = await ok(
      boss,
      "POST",
      `transactions/${created.id}/replace`,
      { reason: "Wrong total", replacement: expense("2000.00") },
    );
    expect(await balanceOf(a)).toBe("0.00"); // paid 1000, share 1000
    await assertReconciles();
    const id = replaced.replacement.id;
    const money = await ok(boss, "GET", `admin/expenses/${id}/split`);
    expect(money).toMatchObject({
      kind: "members",
      paid_by: [{ member_id: a.memberId, amount: "1000.00" }],
    });
    await ok(boss, "POST", `transactions/${id}/void`, { reason: "Not real" });
    expect(await balanceOf(a)).toBe("0.00");
    expect(await balanceOf(b)).toBe("5000.00");
    await assertReconciles();
  });

  it("does not allow the team fund to go below zero", async () => {
    await deposit(people[0], "100.00");
    const short = await call(boss, "POST", "expenses", expense("500.00"));
    expect(short.body.error.code).toBe("INSUFFICIENT_FUNDS");
  });

  it("accepts an expense the fund can cover after own money", async () => {
    await deposit(people[0], "100.00");
    await ok(
      boss,
      "POST",
      "expenses",
      expense("500.00", { paid_by: [paid(people[1], "400")] }),
    );
    expect((await assertReconciles()).team_fund_cash).toBe("0.00");
  });

  it("takes only the team fund's part out of a fund", async () => {
    const fundId = randomUUID();
    db.data.funds.push({
      id: fundId,
      name: "Parts",
      status: "open",
      perPersonAmount: null,
      appliesTo: "none",
      inSummary: true,
      sortOrder: 0,
      dueAt: null,
      version: 1,
    });
    await deposit(people[0], "1000.00");
    db.data.transactions[0].fundId = fundId;
    await ok(
      boss,
      "POST",
      "expenses",
      expense("900.00", {
        fund_id: fundId,
        paid_by: [paid(people[1], "300")],
      }),
    );
    const [fund] = (await loadFundTable(db as unknown as Tx)).funds;
    expect([fund.spent, fund.balance_left]).toEqual(["600.00", "400.00"]);
    // Own money is not a deposit.
    expect(fund.collected).toBe("1000.00");
  });

  it.each([
    [
      "more than the amount",
      [
        ["0", "60"],
        ["1", "50"],
      ],
    ],
    [
      "the same member twice",
      [
        ["0", "10"],
        ["0", "10"],
      ],
    ],
    ["nothing paid", [["0", "0"]]],
  ])("refuses payers: %s", async (_name, rows) => {
    await deposit(people[2], "1000.00");
    const result = await call(
      boss,
      "POST",
      "expenses",
      expense("100.00", {
        paid_by: rows.map(([i, amount]) => paid(people[Number(i)], amount)),
      }),
    );
    expect(result.status).toBe(422);
    expect(db.data.payers).toHaveLength(0);
  });

  it("saves once when the same request is sent twice", async () => {
    await deposit(people[0], "1000.00");
    const key = randomUUID();
    const body = expense("100.00", { paid_by: [paid(people[1], "40")] });
    await ok(boss, "POST", "expenses", body, key);
    await ok(boss, "POST", "expenses", body, key);
    expect(db.data.payers).toHaveLength(1);
    expect(db.data.splits).toHaveLength(1);
  });
});

describe("balance access", () => {
  beforeEach(async () => {
    await deposit(people[0], "1000.00");
    await ok(
      boss,
      "POST",
      "expenses",
      expense("2600.00", { paid_by: [paid(people[1], "1600")] }),
    );
  });

  it("gives a member only their own figures and no payer names", async () => {
    const member = people[3];
    const mine = JSON.stringify(await ok(member, "GET", "me/balance"));
    for (const other of people) {
      expect(mine).not.toContain(other.name);
      expect(mine).not.toContain(other.memberId);
    }
  });

  it("refuses another member's balance", async () => {
    const member = people[3];
    const asked = await call(
      member,
      "GET",
      `me/balance?member_id=${people[0].memberId}`,
    );
    expect(asked.status).toBe(422);
    const id = db.data.transactions[1].id;
    for (const path of [
      "admin/balances",
      "admin/balances/export.csv",
      `admin/expenses/${id}/split`,
    ])
      expect((await call(member, "GET", path)).status, path).toBe(403);
  });

  it("exports every member and the totals for the super admin", async () => {
    const view = await allBalances(db as unknown as Tx);
    const csv = balancesCsv(view);
    expect(csv).toContain("Person 01,Beta,0.00,1600.00,100.00,1500.00");
    expect((await call(boss, "GET", "admin/balances/export.csv")).body).toBe(
      csv.slice(1),
    );
  });
});
