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
  return {
    users,
    members,
    groups,
    sessions,
    admins,
    audits,
    user: {
      findUnique: async ({ where }: { where: Where }) =>
        where.id
          ? (users.get(where.id as string) ?? null)
          : byEmail(where.emailNormalized),
      findUniqueOrThrow: async ({ where }: { where: Where }) =>
        users.get(where.id as string)!,
      create: async ({ data }: { data: Row }) => {
        const row: Row = {
          memberId: null,
          emailVerifiedAt: null,
          statusBeforeSuspension: null,
          reviewedBy: null,
          reviewedAt: null,
          reviewReason: null,
          version: 1,
          createdAt: new Date(),
          ...data,
        };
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
          user: [...users.values()].find((u) => u.memberId === m.id) ?? null,
          authorizedAdmin: adminMatches({ memberId: m.id }) ?? null,
        };
      },
      create: async ({ data }: { data: Row }) => {
        const row: Row = { version: 1, ...data };
        members.set(row.id, row);
        return row;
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
      updateMany: async () => ({ count: 0 }),
    },
    otpChallenge: { updateMany: async () => ({ count: 0 }) },
    auditEvent: {
      create: async ({ data }: { data: Row }) => {
        audits.push(data);
        return data;
      },
    },
  };
}

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  calls: [] as string[],
}));
vi.mock("../src/server/db/mutation", () => ({
  mutate: (work: (tx: unknown) => Promise<unknown>) => {
    state.calls.push("mutate");
    return work(state.db);
  },
}));
vi.mock("../src/server/db/prisma", () => ({ getPrisma: () => state.db }));
vi.mock("../src/server/auth/password", () => ({
  hashPassword: async () => "synthetic-hash",
  verifyPassword: async () => false,
  needsRehash: () => false,
}));
vi.mock("../src/server/services/otp", () => ({
  throttle: async () => {
    state.calls.push("throttle");
  },
  startChallenge: async (userId: string | null) => {
    state.calls.push(`challenge:${userId}`);
    return "synthetic.flow";
  },
  consumeChallenge: async () => undefined,
  resendChallenge: async () => "synthetic.flow",
  challengeResult: {},
}));

import { register, reviewUser } from "../src/server/services/identity";
import { approveSchema } from "../src/server/auth-api";

let db: ReturnType<typeof fakeDb>;
let adminSession: string;
let applicant: Row;
let group: Row;

beforeEach(() => {
  db = fakeDb();
  state.db = db;
  state.calls = [];
  group = { id: randomUUID(), code: "G01", name: "Synthetic Group" };
  db.groups.set(group.id, group);
  const adminMember: Row = {
    id: randomUUID(),
    rosterKey: "synthetic-admin",
    name: "Synthetic Admin",
    groupId: group.id,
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
    createdAt: new Date(),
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
  applicant = {
    id: randomUUID(),
    emailNormalized: "applicant@example.test",
    name: "  Synthetic Applicant  ",
    memberId: null,
    status: "pending",
    emailVerifiedAt: new Date(),
    statusBeforeSuspension: null,
    reviewedBy: null,
    reviewedAt: null,
    reviewReason: null,
    version: 3,
    createdAt: new Date(),
  };
  db.users.set(applicant.id, applicant);
});

describe("registration duplicate email", () => {
  it("rejects an email that already has an account with EMAIL_TAKEN after throttling", async () => {
    await expect(
      register(
        {
          name: "Someone",
          email: "applicant@example.test",
          password: "SyntheticPassword123!",
        },
        "ip",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "EMAIL_TAKEN",
      message:
        "An account with this email already exists. Sign in or use Forgot password.",
    });
    expect(state.calls[0]).toBe("throttle");
    expect(state.calls.some((c) => c.startsWith("challenge:"))).toBe(false);
  });
  it("rejects a reserved administrator email with EMAIL_RESERVED", async () => {
    db.users.clear();
    await expect(
      register(
        {
          name: "Someone",
          email: "admin@example.test",
          password: "SyntheticPassword123!",
        },
        "ip",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "EMAIL_RESERVED",
      message:
        "This email belongs to an administrator. Please sign in instead.",
    });
    expect(db.users.size).toBe(0);
  });
  it("still registers a new email and starts a real challenge", async () => {
    await register(
      {
        name: "New Person",
        email: "new@example.test",
        password: "SyntheticPassword123!",
      },
      "ip",
    );
    const created = [...db.users.values()].find(
      (u) => u.emailNormalized === "new@example.test",
    )!;
    expect(created.status).toBe("unverified");
    expect(state.calls).toEqual([
      "throttle",
      "mutate",
      `challenge:${created.id}`,
    ]);
  });
});

describe("approve with group", () => {
  it("creates exactly one member in the group and links the applicant", async () => {
    const before = db.members.size;
    const view = await reviewUser(
      adminSession,
      applicant.id,
      "approve",
      { group_id: group.id, expected_version: 3 },
      randomUUID(),
    );
    expect(db.members.size).toBe(before + 1);
    const created = [...db.members.values()].find(
      (m) => m.id === view.member_id,
    )!;
    expect(created).toMatchObject({
      name: "Synthetic Applicant",
      groupId: group.id,
      rosterKey: `app-${created.id}`,
    });
    expect(view).toMatchObject({
      status: "approved",
      member_id: created.id,
      version: 4,
    });
    expect(db.users.get(applicant.id)!.reviewedBy).toBeTruthy();
    expect(db.audits.map((a) => a.operation)).toEqual([
      "member.create",
      "user.approve",
    ]);
    expect(db.audits[0].afterValues).toEqual({
      id: created.id,
      name: "Synthetic Applicant",
      group_id: group.id,
    });
  });
  it("rejects an unknown group without creating a member", async () => {
    const before = db.members.size;
    await expect(
      reviewUser(
        adminSession,
        applicant.id,
        "approve",
        { group_id: randomUUID(), expected_version: 3 },
        randomUUID(),
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.members.size).toBe(before);
  });
  it("still links an existing unlinked member", async () => {
    const existing: Row = {
      id: randomUUID(),
      rosterKey: "roster-1",
      name: "Roster Person",
      groupId: group.id,
    };
    db.members.set(existing.id, existing);
    const view = await reviewUser(
      adminSession,
      applicant.id,
      "approve",
      { member_id: existing.id, expected_version: 3 },
      randomUUID(),
    );
    expect(view.member_id).toBe(existing.id);
    expect(db.audits.map((a) => a.operation)).toEqual(["user.approve"]);
  });
  it("keeps the version check", async () => {
    await expect(
      reviewUser(
        adminSession,
        applicant.id,
        "approve",
        { group_id: group.id, expected_version: 2 },
        randomUUID(),
      ),
    ).rejects.toMatchObject({ status: 409, code: "STALE_VERSION" });
  });
  it.each([
    ["both", { member_id: randomUUID(), group_id: randomUUID() }],
    ["neither", {}],
  ])("rejects %s of member_id and group_id", async (_label, ids) => {
    expect(
      approveSchema.safeParse({ ...ids, expected_version: 3 }).success,
    ).toBe(false);
    await expect(
      reviewUser(
        adminSession,
        applicant.id,
        "approve",
        { ...ids, expected_version: 3 },
        randomUUID(),
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(db.users.get(applicant.id)!.status).toBe("pending");
  });
  it("accepts exactly one of member_id or group_id in the route schema", () => {
    expect(
      approveSchema.safeParse({ member_id: randomUUID(), expected_version: 1 })
        .success,
    ).toBe(true);
    expect(
      approveSchema.safeParse({ group_id: randomUUID(), expected_version: 1 })
        .success,
    ).toBe(true);
    expect(
      approveSchema.safeParse({
        group_id: randomUUID(),
        expected_version: 1,
        extra: true,
      }).success,
    ).toBe(false);
  });
});
