import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const isOperator = (v: unknown): v is Where =>
  !!v && typeof v === "object" && !(v instanceof Date);
/** The small part of Prisma's filter language that these services use. */
function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (v === undefined) return true;
    if (k === "OR") return (v as Where[]).some((w) => matches(row, w));
    if (!isOperator(v)) return row[k] === v;
    if ("in" in v) return (v.in as unknown[]).includes(row[k]);
    if ("gte" in v) return !!row[k] && (row[k] as Date) >= (v.gte as Date);
    throw new Error(`Unsupported filter on ${k}`);
  });
}
function table(rows: Row[], view: (r: Row) => Row = (r) => r) {
  const set = (r: Row, data: Where) => {
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      r[k] =
        isOperator(v) && "increment" in v
          ? (r[k] as number) + (v.increment as number)
          : v;
    }
    return view(r);
  };
  const one = (where: Where) => rows.find((r) => matches(r, where));
  const first = async ({ where }: { where: Where }) => {
    const r = one(where);
    return r ? view(r) : null;
  };
  return {
    findUnique: first,
    findFirst: first,
    findUniqueOrThrow: async (q: { where: Where }) => (await first(q))!,
    findMany: async ({ where }: { where?: Where } = {}) =>
      rows.filter((r) => matches(r, where)).map(view),
    create: async ({ data }: { data: Row }) => {
      const r = { ...data };
      rows.push(r);
      return view(r);
    },
    createMany: async ({ data }: { data: Row[] }) => void rows.push(...data),
    update: async ({ where, data }: { where: Where; data: Where }) =>
      set(one(where)!, data),
    updateMany: async ({ where, data }: { where: Where; data: Where }) =>
      void rows.filter((r) => matches(r, where)).forEach((r) => set(r, data)),
    upsert: async (q: { where: Where; create: Row; update: Where }) => {
      const r = one(q.where);
      if (r) return set(r, q.update);
      rows.push({ ...q.create });
      return q.create;
    },
    delete: async ({ where }: { where: Where }) =>
      void rows.splice(rows.indexOf(one(where)!), 1),
    deleteMany: async ({ where }: { where: Where }) => {
      for (const r of rows.filter((x) => matches(x, where)))
        rows.splice(rows.indexOf(r), 1);
    },
    count: async ({ where }: { where: Where }) =>
      rows.filter((r) => matches(r, where)).length,
  };
}
function fakeDb() {
  const users: Row[] = [];
  const members: Row[] = [];
  const groups: Row[] = [];
  const sessions: Row[] = [];
  const admins: Row[] = [];
  const otps: Row[] = [];
  const notifications: Row[] = [];
  const audits: Row[] = [];
  // Relations to a member are always read with select { id, name }.
  const member = (id: unknown) => {
    const m = members.find((x) => x.id === id);
    return m ? { id: m.id, name: m.name } : null;
  };
  const memberView = (m: Row) => ({
    ...m,
    group: groups.find((g) => g.id === m.groupId),
    user: users.find((u) => u.memberId === m.id) ?? null,
    authorizedAdmin: admins.find((a) => a.memberId === m.id) ?? null,
  });
  return {
    rows: {
      users,
      members,
      groups,
      sessions,
      admins,
      otps,
      notifications,
      audits,
    },
    $transaction: (work: unknown) =>
      typeof work === "function"
        ? work(state.db)
        : Promise.all(work as Promise<unknown>[]),
    user: table(users, (u) => ({ ...u, avatar: null })),
    member: table(members, memberView),
    group: {
      ...table(groups, (g) => ({ ...g, teamLead: member(g.teamLeadMemberId) })),
      // Honours the nested "approved account" filter of the Roles page.
      findMany: async (q: {
        where?: Where;
        include?: { members?: { where?: { user: Where } } };
      }) =>
        groups
          .filter((g) => matches(g, q.where))
          .map((g) => ({
            ...g,
            teamLead: member(g.teamLeadMemberId),
            members: members
              .filter((m) => m.groupId === g.id)
              .map(memberView)
              .filter((m) => {
                const filter = q.include?.members?.where?.user;
                return !filter || (!!m.user && matches(m.user, filter));
              }),
          })),
    },
    authorizedAdmin: table(admins, (a) => ({
      ...a,
      member: member(a.memberId),
    })),
    session: table(sessions, (s) => ({
      ...s,
      user: { ...users.find((u) => u.id === s.userId)!, avatar: null },
    })),
    otpChallenge: table(otps),
    notification: table(notifications),
    auditEvent: table(audits),
    userAvatar: table([]),
    transaction: table([]),
    fundMember: table([]),
    extensionRequest: table([]),
    expensePayer: table([]),
    expenseSplitMember: table([]),
    groupRecord: table([]),
    groupRecordPayer: table([]),
    groupRecordShare: table([]),
  };
}

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  otpUser: "",
  started: [] as string[],
}));
vi.mock("../src/server/db/mutation", () => ({
  mutate: (work: (tx: unknown) => Promise<unknown>) => work(state.db),
}));
vi.mock("../src/server/db/prisma", () => ({ getPrisma: () => state.db }));
vi.mock("../src/server/auth/password", () => ({
  hashPassword: async () => "synthetic-hash",
  verifyPassword: async () => true,
  needsRehash: () => false,
}));
vi.mock("../src/server/auth/rate-limit", async (original) => ({
  ...(await original<typeof import("../src/server/auth/rate-limit")>()),
  checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
}));
vi.mock("../src/server/services/otp", () => ({
  throttle: async () => undefined,
  startChallenge: async (_id: string, _email: string, purpose: string) => {
    state.started.push(purpose);
    return "synthetic.flow";
  },
  // A correct admin_login code for state.otpUser.
  consumeChallenge: async (
    _flow: string,
    _code: string,
    _purposes: string[],
    _ip: string,
    effect: (tx: unknown, row: unknown) => Promise<unknown>,
  ) => effect(state.db, { userId: state.otpUser, purpose: "admin_login" }),
  resendChallenge: async () => "synthetic.flow",
  challengeResult: {},
}));
vi.stubEnv("DATABASE_URL", "postgresql://unused:unused@localhost/unused");
vi.stubEnv("JWT_SECRET", "j".repeat(32));
vi.stubEnv("CSRF_HMAC_KEY", "c".repeat(32));
vi.stubEnv("RATE_LIMIT_HMAC_KEY", "r".repeat(32));
vi.stubEnv("PUBLIC_ORIGIN", "http://localhost:3000");
vi.stubEnv("COOKIE_SECURE", "false");

import { NextRequest } from "next/server";
import type { Context } from "../src/server/http";
import { authApi } from "../src/server/auth-api";
import { financeApi } from "../src/server/finance-api";
import { getEnv } from "../src/server/config/env";
import { authority, login, verifyOtp } from "../src/server/services/identity";
import { adminUserIds } from "../src/server/services/notifications";
import { parseResponse } from "../src/lib/response-schemas";

let db: ReturnType<typeof fakeDb>;
type Person = { member: Row; user: Row; session: string; email: string };
let groups: Row[];
let boss: Person;
let second: Person;
let third: Person;
let plain: Person;

function openSession(user: Row, admin: boolean) {
  const id = randomUUID();
  db.rows.sessions.push({
    id,
    userId: user.id,
    kind: "full",
    revokedAt: null,
    adminOtpAt: admin ? new Date() : null,
    expiresAt: new Date(Date.now() + 3600000),
  });
  return id;
}
function person(name: string, group: Row, slot?: number): Person {
  const email = `${name.toLowerCase()}@example.test`;
  const member: Row = {
    id: randomUUID(),
    name,
    groupId: group.id,
    version: 1,
  };
  const user: Row = {
    id: randomUUID(),
    name,
    memberId: member.id,
    emailNormalized: email,
    passwordHash: "synthetic-hash",
    status: "approved",
    statusBeforeSuspension: null,
    emailVerifiedAt: new Date(),
    createdAt: new Date(),
    version: 1,
  };
  db.rows.members.push(member);
  db.rows.users.push(user);
  if (slot)
    db.rows.admins.push({
      slot,
      memberId: member.id,
      emailNormalized: email,
      createdAt: new Date(Date.now() - 60000),
    });
  return { member, user, email, session: openSession(user, !!slot) };
}
/** Runs a request through the real route table, checking 2xx answers against the client contract. */
async function call(
  session: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const c: Context = {
    request: new NextRequest(`http://localhost/api/v1/${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    requestId: randomUUID(),
    sessionId: session,
    ip: "test",
  };
  const response = (await authApi(c, path)) ?? (await financeApi(c, path));
  if (!response) throw new Error(`No route for ${method} ${path}`);
  return parseResponse(`/${path}`, method, await response.json());
}
type Roles = {
  group_admins: { slot: number; holder: { id: string } | null }[];
  groups: {
    code: string;
    eligible_members: { id: string; can_be_group_admin: boolean }[];
  }[];
};
const active = (p: Person) =>
  db.rows.sessions.filter((s) => s.userId === p.user.id && !s.revokedAt).length;
const setAdmin = (slot: number, next: string | null, seen: string | null) =>
  call(boss.session, "PUT", `admin/roles/group-admins/${slot}`, {
    member_id: next,
    expected_member_id: seen,
  });
const setLead = (group: Row, next: string | null, version = group.version) =>
  call(boss.session, "PUT", `admin/roles/team-leads/${group.id}`, {
    member_id: next,
    expected_version: version,
  });

beforeEach(() => {
  db = fakeDb();
  state.db = db;
  state.started = [];
  groups = Array.from({ length: 10 }, (_, i) => ({
    id: randomUUID(),
    code: `G${i + 1}`,
    name: `Group ${i + 1}`,
    adminSlot: i < 5 ? 2 : 3,
    teamLeadMemberId: null,
    version: 1,
  }));
  db.rows.groups.push(...groups);
  boss = person("Boss", groups[0], 1);
  second = person("Second", groups[1], 2);
  third = person("Third", groups[6], 3);
  plain = person("Plain", groups[2]);
});

const id = randomUUID();
const ADMIN_ROUTES: [string, string][] = [
  ["GET", "admin/registrations"],
  ["GET", "admin/members/available"],
  ["GET", "admin/audit-events"],
  ["GET", "admin/extensions"],
  ["GET", "admin/feedback"],
  ["GET", "admin/roles"],
  ["POST", `admin/registrations/${id}/approve`],
  ["POST", `admin/registrations/${id}/reject`],
  ["POST", `admin/users/${id}/suspend`],
  ["POST", `admin/users/${id}/restore`],
  ["POST", `admin/members/${id}/remove`],
  ["POST", "admin/notices"],
  ["POST", `admin/extensions/${id}/decide`],
  ["POST", `admin/feedback/${id}/update`],
  ["POST", "admin/funds"],
  ["POST", "deposits"],
  ["POST", "expenses"],
  ["POST", `transactions/${id}/void`],
  ["POST", `transactions/${id}/replace`],
  ["PATCH", `admin/members/${id}`],
  ["PATCH", `admin/groups/${id}`],
  ["PATCH", `admin/funds/${id}`],
  ["PATCH", `admin/notices/${id}`],
  ["PUT", `admin/funds/${id}/members`],
  ["PUT", "admin/roles/group-admins/2"],
  ["PUT", `admin/roles/team-leads/${id}`],
];
describe("who is an administrator", () => {
  it.each(ADMIN_ROUTES)("%s %s is for slot 1 only", async (method, path) => {
    const body = method === "GET" ? undefined : {};
    for (const who of [second, third, plain])
      await expect(call(who.session, method, path, body)).rejects.toMatchObject(
        { status: 403 },
      );
    // The super admin gets past the access check (an empty body then fails validation).
    const outcome = await call(boss.session, method, path, body).catch(
      (e: unknown) => e,
    );
    expect(outcome).not.toMatchObject({ status: 403 });
  });
  it("applies the same rule inside the services", async () => {
    const as = (p: Person, permission: "admin" | "group_admin" | "member") =>
      authority(db as never, p.session, permission);
    expect(await as(boss, "admin")).toMatchObject({
      isAdmin: true,
      isGroupAdmin: false,
      adminSlot: 1,
    });
    for (const [p, slot] of [
      [second, 2],
      [third, 3],
    ] as const) {
      await expect(as(p, "admin")).rejects.toMatchObject({ status: 403 });
      expect(await as(p, "group_admin")).toMatchObject({
        isAdmin: false,
        isGroupAdmin: true,
        adminSlot: slot,
      });
      expect(await as(p, "member")).toBeTruthy();
    }
    expect(await as(boss, "group_admin")).toBeTruthy();
    await expect(as(plain, "group_admin")).rejects.toMatchObject({
      status: 403,
    });
  });
  it("refuses a slot holder's session that skipped the email code", async () => {
    await expect(
      authority(db as never, openSession(second.user, false), "member"),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("reports role and admin_role in /auth/me", async () => {
    for (const [p, role, admin_role] of [
      [boss, "admin", "super"],
      [second, "member", "group"],
      [plain, "member", null],
    ] as const)
      expect(await call(p.session, "GET", "auth/me")).toMatchObject({
        role,
        admin_role,
      });
  });
  it("sends administrator notifications to the super admin only", async () => {
    expect(await adminUserIds(db as never)).toEqual([boss.user.id]);
  });
});

describe("group admin sign-in", () => {
  const signIn = (p: Person) =>
    login({ email: p.email, password: "Synthetic123!" }, "ip");
  it("asks for one email code after each appointment, then not again", async () => {
    await setAdmin(3, plain.member.id as string, third.member.id as string);
    expect(await signIn(plain)).toHaveProperty("flow");
    expect(state.started).toEqual(["admin_login"]);

    state.otpUser = plain.user.id as string;
    const session = await verifyOtp("flow", "000000", "ip", randomUUID());
    expect(session.seconds).toBe(getEnv().ADMIN_SESSION_SECONDS);
    expect(session.view).toMatchObject({ role: "member", admin_role: "group" });
    expect(
      (await authority(db as never, session.sessionId, "group_admin"))
        .adminSlot,
    ).toBe(3);

    db.rows.otps.push({
      id: randomUUID(),
      userId: plain.user.id,
      purpose: "admin_login",
      consumedAt: new Date(),
    });
    expect(await signIn(plain)).toHaveProperty("session");
  });
  it("does not accept a code from an earlier appointment", async () => {
    db.rows.otps.push({
      id: randomUUID(),
      userId: plain.user.id,
      purpose: "admin_login",
      consumedAt: new Date(Date.now() - 1000),
    });
    await setAdmin(3, plain.member.id as string, third.member.id as string);
    expect(await signIn(plain)).toHaveProperty("flow");
  });
  it("keeps the super admin's sign-in as it was", async () => {
    expect(await signIn(boss)).toHaveProperty("session");
  });
});

describe("group admin slots", () => {
  it("lists holders and candidates without any email address", async () => {
    const roles = (await call(boss.session, "GET", "admin/roles")) as Roles;
    expect(roles.group_admins.map((s) => s.holder?.id)).toEqual([
      second.member.id,
      third.member.id,
    ]);
    // G10 comes after G9, not after G1.
    expect(roles.groups.map((g) => g.code)).toEqual(groups.map((g) => g.code));
    const can = roles.groups.flatMap((g) => g.eligible_members);
    expect(can.filter((m) => m.can_be_group_admin).map((m) => m.id)).toEqual([
      plain.member.id,
    ]);
    expect(JSON.stringify(roles)).not.toContain("@");
  });
  it("replaces a holder, signs both out and uses the email of the user row", async () => {
    const third2 = openSession(third.user, true);
    await setAdmin(3, plain.member.id as string, third.member.id as string);
    expect(db.rows.admins.find((a) => a.slot === 3)).toMatchObject({
      memberId: plain.member.id,
      emailNormalized: plain.email,
    });
    expect([active(third), active(plain)]).toEqual([0, 0]);
    expect([active(boss), active(second)]).toEqual([1, 1]);
    await expect(authority(db as never, third2, "self")).rejects.toMatchObject({
      status: 401,
    });
    expect(
      db.rows.notifications.map((n) => [n.userId, n.type, n.link]),
    ).toEqual([
      [third.user.id, "role_update", "/overview"],
      [plain.user.id, "role_update", "/overview"],
    ]);
    expect(db.rows.audits.at(-1)).toMatchObject({
      operation: "group_admin.set",
      beforeValues: { slot: 3, member_id: third.member.id },
      afterValues: { slot: 3, member_id: plain.member.id },
    });
    expect(JSON.stringify(db.rows.audits)).not.toContain("@");
  });
  it("clears a slot and signs the old holder out", async () => {
    await setAdmin(2, null, second.member.id as string);
    expect(db.rows.admins.map((a) => a.slot)).toEqual([1, 3]);
    expect(active(second)).toBe(0);
  });
  it("never changes slot 1", async () => {
    const before = { ...db.rows.admins[0] };
    for (const slot of ["1", "0", "4", "01"])
      await expect(
        call(boss.session, "PUT", `admin/roles/group-admins/${slot}`, {
          member_id: plain.member.id,
          expected_member_id: boss.member.id,
        }),
      ).rejects.toMatchObject({ name: "ZodError" });
    expect(db.rows.admins[0]).toEqual(before);
    expect(active(boss)).toBe(1);
  });
  it("refuses an email in the request, other holders and unusable accounts", async () => {
    await expect(
      call(boss.session, "PUT", "admin/roles/group-admins/2", {
        member_id: plain.member.id,
        expected_member_id: second.member.id,
        email: "attacker@example.test",
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
    const seen = second.member.id as string;
    for (const holder of [boss, third])
      await expect(
        setAdmin(2, holder.member.id as string, seen),
      ).rejects.toMatchObject({ status: 409, code: "ROLE_ALREADY_HELD" });
    for (const change of [
      { status: "suspended" },
      { status: "approved", emailVerifiedAt: null },
      { emailVerifiedAt: new Date(), memberId: null },
    ]) {
      Object.assign(plain.user, change);
      await expect(
        setAdmin(2, plain.member.id as string, seen),
      ).rejects.toMatchObject({ status: 409, code: "MEMBER_NOT_ELIGIBLE" });
    }
    expect(db.rows.admins).toHaveLength(3);
    expect(active(second)).toBe(1);
  });
  it("rejects a stale screen", async () => {
    await expect(
      setAdmin(2, plain.member.id as string, null),
    ).rejects.toMatchObject({ status: 409, code: "STALE_VERSION" });
    expect(active(second)).toBe(1);
  });
  it("must be removed before the holder can be suspended or removed", async () => {
    const refused = {
      status: 403,
      message: "Remove the group admin role first.",
    };
    const input = { reason: "Synthetic reason", expected_version: 1 };
    await expect(
      call(
        boss.session,
        "POST",
        `admin/users/${second.user.id}/suspend`,
        input,
      ),
    ).rejects.toMatchObject(refused);
    await expect(
      call(
        boss.session,
        "POST",
        `admin/members/${third.member.id}/remove`,
        input,
      ),
    ).rejects.toMatchObject(refused);
    await expect(
      call(boss.session, "POST", `admin/users/${boss.user.id}/suspend`, input),
    ).rejects.toMatchObject({ code: "ADMIN_OPERATOR_ONLY" });
  });
});

describe("team leads", () => {
  it("must belong to the group and have an approved account", async () => {
    await expect(
      setLead(groups[4], plain.member.id as string),
    ).rejects.toMatchObject({ status: 409, code: "MEMBER_NOT_ELIGIBLE" });
    plain.user.status = "suspended";
    await expect(
      setLead(groups[2], plain.member.id as string),
    ).rejects.toMatchObject({ code: "MEMBER_NOT_ELIGIBLE" });
    plain.user.status = "approved";
    await setLead(groups[2], plain.member.id as string);
    expect(groups[2]).toMatchObject({
      teamLeadMemberId: plain.member.id,
      version: 2,
    });
    expect(active(plain)).toBe(1);
    expect(db.rows.notifications).toHaveLength(1);
    await expect(setLead(groups[2], null, 1)).rejects.toMatchObject({
      code: "STALE_VERSION",
    });
    await setLead(groups[2], null);
    expect(groups[2].teamLeadMemberId).toBeNull();
  });
  it("is cleared when the member moves, and kept on a rename", async () => {
    await setLead(groups[2], plain.member.id as string);
    const path = `admin/members/${plain.member.id}`;
    await call(boss.session, "PATCH", path, {
      name: "Renamed",
      group_id: groups[2].id,
      expected_version: 1,
    });
    expect(groups[2].teamLeadMemberId).toBe(plain.member.id);
    db.rows.notifications.length = 0;
    await call(boss.session, "PATCH", path, {
      group_id: groups[3].id,
      expected_version: 2,
    });
    expect(groups[2].teamLeadMemberId).toBeNull();
    expect(db.rows.notifications).toMatchObject([
      { userId: plain.user.id, type: "role_update" },
    ]);
  });
  it.each(["suspended", "removed"])(
    "is cleared when the member is %s",
    async (how) => {
      await setLead(groups[2], plain.member.id as string);
      await call(
        boss.session,
        "POST",
        how === "suspended"
          ? `admin/users/${plain.user.id}/suspend`
          : `admin/members/${plain.member.id}/remove`,
        { reason: "Synthetic reason", expected_version: 1 },
      );
      expect(groups[2]).toMatchObject({ teamLeadMemberId: null, version: 3 });
    },
  );
});

describe("groups a group admin manages", () => {
  const codes = async (p: Person) =>
    (
      (await call(p.session, "GET", "group-admin/groups")) as {
        code: string;
      }[]
    ).map((g) => g.code);
  it("returns only the caller's groups, and all of them to the super admin", async () => {
    expect(await codes(second)).toEqual(["G1", "G2", "G3", "G4", "G5"]);
    expect(await codes(third)).toEqual(["G6", "G7", "G8", "G9", "G10"]);
    expect(await codes(boss)).toHaveLength(10);
  });
  it("answers 403 to a member", async () => {
    await expect(codes(plain)).rejects.toMatchObject({ status: 403 });
  });
  it("shows names and account state, never emails or amounts", async () => {
    db.rows.members.push({
      id: randomUUID(),
      name: "No Account",
      groupId: groups[2].id,
    });
    const rows = (await call(
      second.session,
      "GET",
      "group-admin/groups",
    )) as Row[];
    expect(rows[2]).toEqual({
      id: groups[2].id,
      code: "G3",
      name: "Group 3",
      team_lead: null,
      members: [
        { id: plain.member.id, name: "Plain", has_account: true },
        { id: expect.any(String), name: "No Account", has_account: false },
      ],
    });
    expect(JSON.stringify(rows)).not.toContain("@");
  });
});
