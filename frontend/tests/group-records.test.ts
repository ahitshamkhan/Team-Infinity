import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { table, type Row } from "./fake-db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  tasks: [] as Promise<void>[],
  mail: [] as { to: string[]; subject: string; text: string }[],
  mailFails: false,
}));
vi.mock("../src/server/db/mutation", () => ({
  mutate: (work: (tx: unknown) => Promise<unknown>) => work(state.db),
}));
vi.mock("../src/server/db/prisma", () => ({ getPrisma: () => state.db }));
vi.mock("../src/server/services/account-mail", async (original) => ({
  ...(await original<typeof import("../src/server/services/account-mail")>()),
  afterResponse: (task: () => Promise<void>) => void state.tasks.push(task()),
}));
vi.mock("../src/server/services/mail", async (original) => ({
  ...(await original<typeof import("../src/server/services/mail")>()),
  sendNoticeEmails: async (to: string[], subject: string, text: string) => {
    if (state.mailFails) throw new Error("synthetic SMTP failure");
    state.mail.push({ to, subject, text });
    return { sent: to.length, failed: 0 };
  },
}));
vi.stubEnv("DATABASE_URL", "postgresql://unused:unused@localhost/unused");
vi.stubEnv("JWT_SECRET", "j".repeat(32));
vi.stubEnv("CSRF_HMAC_KEY", "c".repeat(32));
vi.stubEnv("RATE_LIMIT_HMAC_KEY", "r".repeat(32));
vi.stubEnv("PUBLIC_ORIGIN", "http://localhost:3000");
vi.stubEnv("COOKIE_SECURE", "false");

import { NextRequest } from "next/server";
import { parseResponse } from "../src/lib/response-schemas";
import { toErrorView } from "../src/server/errors/app-error";
import { financeApi } from "../src/server/finance-api";
import type { Context } from "../src/server/http";

const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));

function fakeDb() {
  const data = {
    groups: [] as Row[],
    members: [] as Row[],
    users: [] as Row[],
    sessions: [] as Row[],
    admins: [] as Row[],
    records: [] as Row[],
    payers: [] as Row[],
    shares: [] as Row[],
    transactions: [] as Row[],
    audits: [] as Row[],
    notifications: [] as Row[],
  };
  const member = (id: unknown) => data.members.find((m) => m.id === id) ?? null;
  const user = (id: unknown) => data.users.find((u) => u.id === id) ?? null;
  const withMember = (r: Row) => ({ ...r, member: member(r.memberId) });
  const db = {
    data,
    $transaction: (work: (tx: unknown) => unknown) => work(state.db),
    group: table(data.groups, {
      teamLead: (g) => {
        const m = member(g.teamLeadMemberId);
        return m && { id: m.id, name: m.name };
      },
      _count: (g) => ({
        members: data.members.filter((m) => m.groupId === g.id).length,
      }),
    }),
    member: table(data.members),
    user: table(data.users),
    session: table(data.sessions, {
      user: (s) => ({ ...user(s.userId)!, avatar: null }),
    }),
    authorizedAdmin: table(data.admins),
    groupRecord: table(
      data.records,
      {
        group: (r) => data.groups.find((g) => g.id === r.groupId)!,
        member: (r) => member(r.memberId),
        creator: (r) => user(r.createdBy),
        decider: (r) => user(r.decidedBy),
        payers: (r) =>
          data.payers.filter((p) => p.recordId === r.id).map(withMember),
        shares: (r) =>
          data.shares.filter((s) => s.recordId === r.id).map(withMember),
        changes: (r) => data.records.filter((c) => c.replacesId === r.id),
      },
      () => ({
        createdAt: new Date(),
        version: 1,
        memberId: null,
        decidedBy: null,
        decidedAt: null,
        decisionNote: null,
        replacesId: null,
      }),
    ),
    groupRecordPayer: table(data.payers),
    groupRecordShare: table(data.shares),
    transaction: table(data.transactions, {
      replacedBy: () => null,
      fund: () => null,
    }),
    auditEvent: table(data.audits),
    notification: table(data.notifications),
  };
  return db;
}

type Person = {
  memberId: string;
  userId: string;
  session: string;
  email: string;
};
let db: ReturnType<typeof fakeDb>;
let alpha: Row;
let beta: Row;
/** slot 1; slot 2 looks after Alpha; slot 3 looks after Beta. */
let boss: Person;
let adminA: Person;
let adminB: Person;
let lead: Person;
let member: Person;
let otherLead: Person;
let outsider: Person;
let count = 0;

function join(group: Row, slot?: number): Person {
  const n = ++count;
  const person = {
    memberId: randomUUID(),
    userId: randomUUID(),
    session: randomUUID(),
    email: `p${n}@example.invalid`,
  };
  db.data.members.push({
    id: person.memberId,
    name: `Person ${n}`,
    groupId: group.id,
    createdAt: at(n),
  });
  db.data.users.push({
    id: person.userId,
    name: `Person ${n}`,
    emailNormalized: person.email,
    status: "approved",
    emailVerifiedAt: at(0),
    memberId: person.memberId,
  });
  db.data.sessions.push({
    id: person.session,
    userId: person.userId,
    kind: "full",
    revokedAt: null,
    adminOtpAt: slot ? at(0) : null,
    expiresAt: new Date(Date.now() + 3600000),
  });
  if (slot)
    db.data.admins.push({
      slot,
      memberId: person.memberId,
      emailNormalized: person.email,
    });
  return person;
}

beforeEach(() => {
  count = 0;
  db = fakeDb();
  state.db = db;
  state.tasks = [];
  state.mail = [];
  state.mailFails = false;
  alpha = { id: randomUUID(), code: "G1", name: "Alpha", adminSlot: 2 };
  beta = { id: randomUUID(), code: "G2", name: "Beta", adminSlot: 3 };
  db.data.groups.push(alpha, beta);
  for (const g of db.data.groups)
    Object.assign(g, { version: 1, teamLeadMemberId: null });
  const home = { id: randomUUID(), code: "G3", name: "Gamma" };
  db.data.groups.push({
    ...home,
    version: 1,
    adminSlot: null,
    teamLeadMemberId: null,
  });
  boss = join(home, 1);
  adminA = join(home, 2);
  adminB = join(home, 3);
  lead = join(alpha);
  member = join(alpha);
  otherLead = join(beta);
  outsider = join(beta);
  alpha.teamLeadMemberId = lead.memberId;
  beta.teamLeadMemberId = otherLead.memberId;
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
    const value = await response.json();
    await Promise.all(state.tasks);
    // Every success must also pass the client's strict schema.
    parseResponse(`/${path}`, method, value);
    return { status: response.status, body: value };
  } catch (error) {
    const mapped = toErrorView(error);
    if (mapped.status === 500) throw error;
    return { status: mapped.status, body: mapped.body as never };
  }
}

const deposit = (amount = "900.00", extra: object = {}) => ({
  kind: "deposit",
  member_id: member.memberId,
  title: "SECRET-TITLE",
  note: "SECRET-NOTE",
  amount,
  business_date: "2026-01-02",
  ...extra,
});
const purchase = (amount = "300.00", extra: object = {}) => ({
  kind: "purchase",
  title: "Parts",
  amount,
  business_date: "2026-01-03",
  ...extra,
});
const records = () => `groups/${alpha.id}/records`;
async function add(body: object, by = lead) {
  const result = await call(by, "POST", records(), body);
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body;
}
const decide = (
  by: Person,
  record: { id: string; version: number },
  decision = "approve",
) =>
  call(by, "POST", `group-records/${record.id}/decide`, {
    expected_version: record.version,
    decision,
    ...(decision === "reject" ? { note: "Not correct" } : {}),
  });
async function approved(body: object) {
  const result = await decide(adminA, await add(body));
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body;
}
const overview = async (by = lead) => (await call(by, "GET", records())).body;

const everyone = () =>
  Object.entries({
    boss,
    adminA,
    adminB,
    lead,
    member,
    otherLead,
    outsider,
  });

describe("who can read a group's money", () => {
  const allowed = ["boss", "adminA", "lead", "member"];

  it("every role against every read route of Alpha", async () => {
    const record = await approved(deposit());
    for (const [role, person] of everyone()) {
      const may = allowed.includes(role);
      for (const path of [
        records(),
        `group-records/${record.id}`,
        `transactions?group_id=${alpha.id}`,
      ])
        expect(
          (await call(person, "GET", path)).status,
          `${role} ${path}`,
        ).toBe(may ? 200 : 403);
      const list = (await call(person, "GET", "groups")).body;
      const inList = list.find((g: { id: string }) => g.id === alpha.id);
      const one = (await call(person, "GET", `groups/${alpha.id}`)).body;
      for (const group of [inList, one]) {
        expect(group.contribution === null, role).toBe(!may);
        expect(group.expenditure === null, role).toBe(!may);
      }
      // The main ledger is unchanged.
      expect((await call(person, "GET", "transactions")).status).toBe(200);
    }
  });

  it("shows approvals only for the caller's own scope", async () => {
    await add(deposit());
    for (const [role, person] of everyone()) {
      const result = await call(person, "GET", "group-approvals");
      if (["boss", "adminA", "adminB"].includes(role))
        expect(result.body.total, role).toBe(role === "adminB" ? 0 : 1);
      else expect(result.status, role).toBe(403);
    }
  });

  it("takes access away when a member changes group", async () => {
    const record = await approved(deposit());
    db.data.members.find((m) => m.id === member.memberId)!.groupId = beta.id;
    expect((await call(member, "GET", records())).status).toBe(403);
    expect(
      (await call(member, "GET", `group-records/${record.id}`)).status,
    ).toBe(403);
    const moved = (await overview()).balances.find(
      (b: { member_id: string }) => b.member_id === member.memberId,
    );
    expect(moved).toMatchObject({ current: false, balance: "900.00" });
  });
});

describe("who can change records", () => {
  it("only the current team lead adds, edits and cancels", async () => {
    const record = await add(deposit());
    for (const [role, person] of everyone()) {
      if (role === "lead") continue;
      for (const [method, path, body] of [
        ["POST", records(), deposit()],
        [
          "PATCH",
          `group-records/${record.id}`,
          { ...deposit(), expected_version: 1 },
        ],
        ["POST", `group-records/${record.id}/cancel`, { expected_version: 1 }],
      ] as const)
        expect(
          (await call(person, method, path, body)).status,
          `${role} ${method} ${path}`,
        ).toBe(403);
    }
    expect(db.data.records).toHaveLength(1);
  });

  it("only the group's admin or the super admin decides and voids", async () => {
    const record = await add(deposit());
    for (const person of [adminB, lead, member, otherLead, outsider])
      expect((await decide(person, record)).status).toBe(403);
    const done = await decide(adminA, record);
    expect(done.body.status).toBe("approved");
    for (const person of [adminB, lead, member, otherLead, outsider])
      expect(
        (
          await call(person, "POST", `group-records/${record.id}/void`, {
            expected_version: 2,
            reason: "Not real",
          })
        ).status,
      ).toBe(403);
    const voided = await call(boss, "POST", `group-records/${record.id}/void`, {
      expected_version: 2,
      reason: "Not real",
    });
    expect(voided.body.status).toBe("voided");
  });

  it("refuses a change request or a person from another group", async () => {
    const record = await approved(deposit());
    const stolen = await call(otherLead, "POST", `groups/${beta.id}/records`, {
      ...deposit("1.00", { member_id: outsider.memberId }),
      replaces_id: record.id,
    });
    expect(stolen.status).toBe(403);
    const wrong = await call(
      lead,
      "POST",
      records(),
      deposit("1.00", { member_id: outsider.memberId }),
    );
    expect(wrong.status).toBe(422);
  });

  it("refuses self approval, also for the super admin", async () => {
    // The group admin leads the group, and the super admin created the record.
    db.data.members.find((m) => m.id === adminA.memberId)!.groupId = alpha.id;
    alpha.teamLeadMemberId = adminA.memberId;
    const own = await add(
      deposit("5.00", { member_id: adminA.memberId }),
      adminA,
    );
    expect((await decide(adminA, own)).status).toBe(403);
    expect((await decide(boss, own)).status).toBe(200);

    db.data.members.find((m) => m.id === boss.memberId)!.groupId = alpha.id;
    alpha.teamLeadMemberId = boss.memberId;
    const mine = await add(deposit("5.00", { member_id: boss.memberId }), boss);
    expect((await decide(boss, mine)).status).toBe(403);
  });

  it("leaves an empty slot to the super admin", async () => {
    db.data.admins.splice(
      db.data.admins.findIndex((a) => a.slot === 2),
      1,
    );
    const record = await add(deposit());
    expect(state.mail[0].to).toEqual([boss.email]);
    expect((await decide(adminB, record)).status).toBe(403);
    expect((await decide(boss, record)).status).toBe(200);
  });
});

describe("approval flow and money", () => {
  it("counts only approved records and keeps member balances", async () => {
    await approved(deposit("900.00"));
    await add(purchase("500.00"));
    expect((await overview()).money).toBe("900.00");
    await approved(
      purchase("100.01", {
        paid_by: [{ member_id: lead.memberId, amount: "60" }],
      }),
    );
    const view = await overview(member);
    expect(view.money).toBe("859.99");
    const balances = Object.fromEntries(
      view.balances.map((b: { member_id: string; balance: string }) => [
        b.member_id,
        b.balance,
      ]),
    );
    expect(balances[lead.memberId]).toBe("9.99"); // 60 - 50.01
    expect(balances[member.memberId]).toBe("850.00"); // 900 - 50.00
    // Nothing reaches the team fund.
    expect(db.data.transactions).toHaveLength(0);
  });

  it("replaces an approved record only when the change is approved", async () => {
    const first = await approved(deposit("900.00"));
    const change = await add(deposit("400.00", { replaces_id: first.id }));
    expect((await overview()).money).toBe("900.00");
    const twice = await call(
      lead,
      "POST",
      records(),
      deposit("1.00", { replaces_id: first.id }),
    );
    expect(twice.body.error.code).toBe("CHANGE_PENDING");
    expect((await decide(adminA, change)).status).toBe(200);
    const view = await overview();
    expect(view.money).toBe("400.00");
    expect(
      view.records.find((r: { id: string }) => r.id === first.id).status,
    ).toBe("replaced");
  });

  it("never lets group money go below zero", async () => {
    const short = await decide(adminA, await add(purchase("10.00")));
    expect(short.body.error.code).toBe("GROUP_MONEY_NEGATIVE");
    const funded = await approved(deposit("100.00"));
    await approved(purchase("80.00"));
    const smaller = await add(deposit("50.00", { replaces_id: funded.id }));
    expect((await decide(adminA, smaller)).status).toBe(409);
    const voided = await call(
      adminA,
      "POST",
      `group-records/${funded.id}/void`,
      { expected_version: funded.version, reason: "Not real" },
    );
    expect(voided.status).toBe(409);
    const view = await overview();
    expect(view.money).toBe("20.00");
    expect(
      view.records.find((r: { id: string }) => r.id === funded.id).status,
    ).toBe("approved");
  });

  it("edits a rejected record, sends it again and rejects stale versions", async () => {
    const record = await add(deposit());
    const rejected = (await decide(adminA, record, "reject")).body;
    expect(rejected.status).toBe("rejected");
    const path = `group-records/${record.id}`;
    const stale = await call(lead, "PATCH", path, {
      ...deposit("10.00"),
      expected_version: 1,
    });
    expect(stale.body.error.code).toBe("STALE_VERSION");
    const sent = await call(lead, "PATCH", path, {
      ...deposit("10.00"),
      expected_version: rejected.version,
    });
    expect(sent.body).toMatchObject({
      status: "pending",
      version: 3,
      decision_note: null,
    });
    expect((await decide(adminA, record)).body.error.code).toBe(
      "STALE_VERSION",
    );
    expect((await decide(adminA, sent.body)).status).toBe(200);
  });

  it("cannot edit or cancel an approved record", async () => {
    const record = await approved(deposit());
    const edit = await call(lead, "PATCH", `group-records/${record.id}`, {
      ...deposit("1.00"),
      expected_version: record.version,
    });
    const cancel = await call(
      lead,
      "POST",
      `group-records/${record.id}/cancel`,
      { expected_version: record.version },
    );
    expect([edit.status, cancel.status]).toEqual([409, 409]);
  });

  it("saves one record when the same request is sent twice", async () => {
    const key = randomUUID();
    const first = await call(lead, "POST", records(), deposit(), key);
    const again = await call(lead, "POST", records(), deposit(), key);
    expect([first.body.id, again.body.id]).toEqual([key, key]);
    expect(db.data.records).toHaveLength(1);
    expect(state.mail).toHaveLength(1);
    const different = await call(lead, "POST", records(), deposit("1.00"), key);
    expect(different.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
  });
});

describe("messages and audit", () => {
  it("mails the approver and tells the team lead, without amounts", async () => {
    const record = await add(deposit("7777.77"));
    expect(state.mail).toEqual([
      {
        to: [adminA.email],
        subject: "Group record waiting",
        text: expect.stringContaining("Alpha"),
      },
    ]);
    await decide(adminA, record);
    expect(db.data.notifications.map((n) => [n.userId, n.dedupeKey])).toEqual([
      [adminA.userId, `group-record:${record.id}:1:waiting`],
      [lead.userId, `group-record:${record.id}:2:decided`],
    ]);
    const sent = JSON.stringify([state.mail, db.data.notifications]);
    const audits = JSON.stringify(db.data.audits);
    for (const secret of ["7777.77", "SECRET-TITLE", "SECRET-NOTE"]) {
      expect(sent).not.toContain(secret);
      expect(audits).not.toContain(secret);
    }
    expect(db.data.audits.map((a) => a.afterValues)).toEqual([
      { id: record.id, status: "pending", version: 1 },
      { id: record.id, status: "approved", version: 2 },
    ]);
  });

  it("keeps the record when the mail cannot be sent", async () => {
    state.mailFails = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await add(deposit());
    expect(db.data.records).toHaveLength(1);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
