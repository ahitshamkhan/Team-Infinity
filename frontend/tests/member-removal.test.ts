import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string };
type Where = Record<string, unknown>;

/** Minimal in-memory stand-in for the Prisma transaction client used by identity.ts. */
function fakeDb() {
  const users = new Map<string, Row>();
  const members = new Map<string, Row>();
  const groups = new Map<string, Row>();
  const sessions = new Map<string, Row>();
  const admins: { slot: number; memberId: string; emailNormalized: string }[] =
    [];
  const audits: Row[] = [];
  const transactions: Row[] = [];
  const fundMembers: Row[] = [];
  const extensions: Row[] = [];
  const payers: Row[] = [];
  const splitMembers: Row[] = [];
  const groupHistory: Row[] = [];
  const countOf = async ({ where }: { where: Where }) =>
    groupHistory.filter((t) => t.memberId === where.memberId).length;
  const avatars: Row[] = [];
  const notifications: Row[] = [];
  const otps: Row[] = [];
  const byEmail = (email: unknown) =>
    [...users.values()].find((u) => u.emailNormalized === email) ?? null;
  const adminMatches = (w: Where) =>
    admins.find((a) =>
      Object.entries(w).every(([k, v]) => a[k as keyof typeof a] === v),
    );
  const applyUpdate = (row: Row, data: Where) => {
    for (const [k, v] of Object.entries(data))
      row[k] =
        v && typeof v === "object" && "increment" in v
          ? (row[k] as number) + (v as { increment: number }).increment
          : v;
    return row;
  };
  const forUser = (rows: Row[], userId: unknown) =>
    rows.filter((r) => r.userId === userId);
  return {
    users,
    members,
    groups,
    sessions,
    admins,
    audits,
    transactions,
    fundMembers,
    extensions,
    payers,
    splitMembers,
    groupHistory,
    avatars,
    notifications,
    otps,
    user: {
      findUnique: async ({ where }: { where: Where }) =>
        where.id
          ? (users.get(where.id as string) ?? null)
          : byEmail(where.emailNormalized),
      create: async ({ data }: { data: Row }) => {
        const row: Row = { memberId: null, version: 1, ...data };
        users.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: Where; data: Where }) =>
        applyUpdate(users.get(where.id as string)!, data),
    },
    member: {
      findUnique: async ({ where }: { where: Where }) => {
        const m = members.get(where.id as string);
        if (!m) return null;
        return {
          ...m,
          group: groups.get(m.groupId as string),
          user: [...users.values()].find((u) => u.memberId === m.id) ?? null,
          authorizedAdmin: adminMatches({ memberId: m.id }) ?? null,
        };
      },
      delete: async ({ where }: { where: Where }) => {
        members.delete(where.id as string);
      },
    },
    group: {
      findUnique: async ({ where }: { where: Where }) =>
        [...groups.values()].find((g) =>
          Object.entries(where).every(([k, v]) => g[k] === v),
        ) ?? null,
      update: async ({ where, data }: { where: Where; data: Where }) =>
        applyUpdate(groups.get(where.id as string)!, data),
    },
    transaction: {
      count: async ({ where }: { where: Where }) =>
        transactions.filter((t) => t.memberId === where.memberId).length,
    },
    fundMember: {
      count: async ({ where }: { where: Where }) =>
        fundMembers.filter((t) => t.memberId === where.memberId).length,
    },
    extensionRequest: {
      count: async ({ where }: { where: Where }) =>
        extensions.filter((t) => t.memberId === where.memberId).length,
    },
    expensePayer: {
      count: async ({ where }: { where: Where }) =>
        payers.filter((t) => t.memberId === where.memberId).length,
    },
    expenseSplitMember: {
      count: async ({ where }: { where: Where }) =>
        splitMembers.filter((t) => t.memberId === where.memberId).length,
    },
    groupRecord: { count: countOf },
    groupRecordPayer: { count: async () => 0 },
    groupRecordShare: { count: async () => 0 },
    authorizedAdmin: {
      findUnique: async ({ where }: { where: Where }) =>
        adminMatches(where) ?? null,
      findFirst: async ({ where }: { where: { OR: Where[] } }) =>
        where.OR.map(adminMatches).find(Boolean) ?? null,
    },
    session: {
      findUnique: async ({ where }: { where: Where }) => {
        const s = sessions.get(where.id as string);
        if (!s) return null;
        return {
          ...s,
          user: { ...users.get(s.userId as string)!, avatar: null },
        };
      },
      updateMany: async ({ where, data }: { where: Where; data: Where }) => {
        for (const s of forUser([...sessions.values()], where.userId))
          if (!s.revokedAt) applyUpdate(s, data);
        return { count: 0 };
      },
    },
    otpChallenge: {
      updateMany: async ({ where, data }: { where: Where; data: Where }) => {
        for (const o of forUser(otps, where.userId))
          if (!o.revokedAt && !o.consumedAt) applyUpdate(o, data);
        return { count: 0 };
      },
    },
    userAvatar: {
      deleteMany: async ({ where }: { where: Where }) => {
        for (const r of forUser(avatars, where.userId))
          avatars.splice(avatars.indexOf(r), 1);
      },
    },
    notification: {
      deleteMany: async ({ where }: { where: Where }) => {
        for (const r of forUser(notifications, where.userId))
          notifications.splice(notifications.indexOf(r), 1);
      },
    },
    auditEvent: {
      create: async ({ data }: { data: Row }) => {
        audits.push(data);
        return data;
      },
    },
  };
}

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("../src/server/db/mutation", () => ({
  mutate: (work: (tx: unknown) => Promise<unknown>) => work(state.db),
}));
vi.mock("../src/server/db/prisma", () => ({ getPrisma: () => state.db }));
vi.mock("../src/server/auth/password", () => ({
  hashPassword: async () => "synthetic-hash",
  verifyPassword: async () => false,
  needsRehash: () => false,
}));
vi.mock("../src/server/auth/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  RATE_LIMITS: {
    memberRemove: { account: {} },
    avatarWrite: { account: {}, ip: {} },
  },
}));
vi.mock("../src/server/services/otp", () => ({
  throttle: async () => undefined,
  startChallenge: async () => "synthetic.flow",
  consumeChallenge: async () => undefined,
  resendChallenge: async () => "synthetic.flow",
  challengeResult: {},
}));

import {
  maskEmail,
  register,
  removeMember,
} from "../src/server/services/identity";

let db: ReturnType<typeof fakeDb>;
let adminSession: string;
let adminMember: Row;
let group: Row;
let member: Row;
let user: Row;
const EMAIL = "person@gmail.com";
const input = (over: Record<string, unknown> = {}) => ({
  expected_version: 1,
  reason: "Synthetic removal reason",
  ...over,
});

beforeEach(() => {
  db = fakeDb();
  state.db = db;
  group = { id: randomUUID(), code: "G01", name: "Synthetic Group" };
  db.groups.set(group.id, group);
  adminMember = {
    id: randomUUID(),
    rosterKey: "synthetic-admin",
    name: "Synthetic Admin",
    groupId: group.id,
    version: 1,
  };
  db.members.set(adminMember.id, adminMember);
  db.admins.push({
    slot: 1,
    memberId: adminMember.id,
    emailNormalized: "admin@example.test",
  });
  const adminUser: Row = {
    id: randomUUID(),
    emailNormalized: "admin@example.test",
    name: "Synthetic Admin",
    memberId: adminMember.id,
    status: "approved",
    emailVerifiedAt: new Date(),
    version: 1,
  };
  db.users.set(adminUser.id, adminUser);
  adminSession = randomUUID();
  db.sessions.set(adminSession, {
    id: adminSession,
    userId: adminUser.id,
    kind: "full",
    revokedAt: null,
    adminOtpAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  });
  member = {
    id: randomUUID(),
    rosterKey: "synthetic-member",
    name: "Synthetic Member",
    groupId: group.id,
    version: 1,
  };
  db.members.set(member.id, member);
  user = {
    id: randomUUID(),
    emailNormalized: EMAIL,
    name: "Synthetic Member",
    memberId: member.id,
    status: "approved",
    emailVerifiedAt: new Date(),
    version: 4,
  };
  db.users.set(user.id, user);
  db.sessions.set("member-session", {
    id: "member-session",
    userId: user.id,
    revokedAt: null,
  });
  db.otps.push({ id: randomUUID(), userId: user.id, revokedAt: null });
  db.avatars.push({ id: "a", userId: user.id });
  db.notifications.push({ id: "n", userId: user.id });
});

describe("removeMember", () => {
  it("deletes a member with no history, unlinks the user and frees the email", async () => {
    const result = await removeMember(
      adminSession,
      member.id,
      input(),
      randomUUID(),
    );
    expect(result).toEqual({ member_deleted: true, account_removed: true });
    expect(db.members.has(member.id)).toBe(false);
    expect(user).toMatchObject({
      status: "rejected",
      memberId: null,
      emailNormalized: `removed+${user.id}@removed.invalid`,
      reviewReason: "Synthetic removal reason",
      version: 5,
    });
    expect(user.reviewedBy).toBeTruthy();
    expect(user.reviewedAt).toBeInstanceOf(Date);
    expect(db.users.has(user.id)).toBe(true);
    expect(db.sessions.get("member-session")!.revokedAt).toBeInstanceOf(Date);
    expect(db.otps[0].revokedAt).toBeInstanceOf(Date);
    expect(db.avatars).toHaveLength(0);
    expect(db.notifications).toHaveLength(0);
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0]).toMatchObject({
      operation: "member.remove",
      entityId: member.id,
      beforeValues: {
        name: "Synthetic Member",
        group: "Synthetic Group",
        user_id: user.id,
        email: "p***@gmail.com",
      },
      afterValues: { deleted: true },
      reason: "Synthetic removal reason",
    });
  });

  it.each([
    ["transactions", () => db.transactions],
    ["fund memberships", () => db.fundMembers],
    ["extension requests", () => db.extensions],
    ["own money in an expense", () => db.payers],
    ["a share of a chosen split", () => db.splitMembers],
    ["group records", () => db.groupHistory],
  ])(
    "keeps the member but removes the account when it has %s",
    async (_n, rows) => {
      rows().push({ id: randomUUID(), memberId: member.id });
      const result = await removeMember(
        adminSession,
        member.id,
        input(),
        randomUUID(),
      );
      expect(result).toEqual({ member_deleted: false, account_removed: true });
      expect(db.members.has(member.id)).toBe(true);
      expect(user).toMatchObject({
        memberId: null,
        status: "rejected",
        emailNormalized: `removed+${user.id}@removed.invalid`,
      });
      expect(db.audits[0].afterValues).toEqual({ account_removed: true });
    },
  );

  it("removes a roster member that never had an account", async () => {
    db.users.delete(user.id);
    const result = await removeMember(
      adminSession,
      member.id,
      input(),
      randomUUID(),
    );
    expect(result).toEqual({ member_deleted: true, account_removed: false });
    expect(db.audits[0].beforeValues).not.toHaveProperty("email");
  });

  it("refuses an administrator member", async () => {
    await expect(
      removeMember(adminSession, adminMember.id, input(), randomUUID()),
    ).rejects.toMatchObject({ status: 403, code: "ADMIN_OPERATOR_ONLY" });
    expect(db.members.has(adminMember.id)).toBe(true);
    expect(db.audits).toHaveLength(0);
  });

  it("refuses a group admin with its own message", async () => {
    db.admins.push({ slot: 3, memberId: member.id, emailNormalized: EMAIL });
    await expect(
      removeMember(adminSession, member.id, input(), randomUUID()),
    ).rejects.toMatchObject({
      status: 403,
      message: "Remove the group admin role first.",
    });
    expect(db.members.has(member.id)).toBe(true);
  });

  it("clears the team lead, also when the member record is kept", async () => {
    Object.assign(group, { teamLeadMemberId: member.id, version: 4 });
    db.transactions.push({ id: randomUUID(), memberId: member.id });
    await removeMember(adminSession, member.id, input(), randomUUID());
    expect(db.members.has(member.id)).toBe(true);
    expect(group).toMatchObject({ teamLeadMemberId: null, version: 5 });
    expect(db.audits.map((a) => a.operation)).toContain(
      "group.team_lead.clear",
    );
  });

  it("rejects a stale member version without changing anything", async () => {
    await expect(
      removeMember(
        adminSession,
        member.id,
        input({ expected_version: 9 }),
        randomUUID(),
      ),
    ).rejects.toMatchObject({ status: 409, code: "STALE_VERSION" });
    expect(db.members.has(member.id)).toBe(true);
    expect(user.emailNormalized).toBe(EMAIL);
    expect(db.audits).toHaveLength(0);
  });

  it("lets the same person register again with the original email", async () => {
    await expect(
      register(
        { name: "Again", email: EMAIL, password: "SyntheticPassword123!" },
        "ip",
      ),
    ).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
    await removeMember(adminSession, member.id, input(), randomUUID());
    await expect(
      register(
        { name: "Again", email: EMAIL, password: "SyntheticPassword123!" },
        "ip",
      ),
    ).resolves.toBe("synthetic.flow");
    expect(
      [...db.users.values()].filter((u) => u.emailNormalized === EMAIL),
    ).toHaveLength(1);
  });
});

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("alice@gmail.com")).toBe("a***@gmail.com");
  });
});
