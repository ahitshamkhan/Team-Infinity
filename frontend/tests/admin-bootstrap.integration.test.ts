import "dotenv/config";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { beforeAll, beforeEach, afterAll, expect, it, vi } from "vitest";
import {
  bootstrapAdmin,
  assertAdminIdentityMatch,
} from "../prisma/scripts/admin-bootstrap";
import { verifyPassword } from "../src/server/auth/password";

const schema = `test_bootstrap_${randomUUID().replaceAll("-", "")}`;
const connectionString =
  process.env.TEST_DATABASE_URL ??
  process.env.DIRECT_URL ??
  process.env.DATABASE_URL;
const owner = new Client({ connectionString });
const db = new PrismaClient({
  adapter: new PrismaPg(
    {
      connectionString,
      options: `-c role=cfp_provisioning -c search_path=${schema}`,
    },
    { schema },
  ),
});
const fixture = new PrismaClient({
  adapter: new PrismaPg(
    { connectionString, options: `-c search_path=${schema}` },
    { schema },
  ),
});
const state = vi.hoisted(() => ({
  db: undefined as PrismaClient | undefined,
  mailbox: new Map<string, string>(),
}));
vi.mock("../src/server/db/prisma", () => ({
  getPrisma: () => {
    if (!state.db) throw Error("No test DB");
    return state.db;
  },
}));
vi.mock("../src/server/services/mail", () => ({
  sendOtp: async (email: string, code: string) => {
    state.mailbox.set(email, code);
  },
}));
import { login, verifyOtp, authority } from "../src/server/services/identity";
const input = { email: "admin1@example.test", operator: "synthetic-operator" };
const password = "Synthetic bootstrap password 2026!";
let memberIds: string[] = [];
let created = false;

beforeAll(async () => {
  await owner.connect();
  await owner.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  await owner.query(`SET search_path TO "${schema}"`);
  for (const migration of [
    "20261126195807_init",
    "20261126200132_fix_check_constraint_null_guards",
  ]) {
    await owner.query(
      readFileSync(`prisma/migrations/${migration}/migration.sql`, "utf8"),
    );
  }
  // Use the applied provisioning grants, scoped only to this synthetic schema.
  const sql = readFileSync("prisma/scripts/database-roles.sql", "utf8");
  const grants = sql
    .slice(
      sql.indexOf("GRANT USAGE ON SCHEMA public TO cfp_provisioning"),
      sql.indexOf("-- 4. Application runtime"),
    )
    .replace("SCHEMA public", `SCHEMA "${schema}"`)
    .split("\n")
    .filter((line) => !line.includes('"_prisma_migrations"'))
    .join("\n");
  await owner.query(grants);
  for (const [key, value] of Object.entries({
    OTP_HMAC_KEY: "o".repeat(32),
    JWT_SECRET: "j".repeat(32),
    CSRF_HMAC_KEY: "c".repeat(32),
    RATE_LIMIT_HMAC_KEY: "r".repeat(32),
  }))
    vi.stubEnv(key, value);
  state.db = fixture;
}, 30000);

beforeEach(async () => {
  await owner.query(
    "TRUNCATE audit_events, sessions, otp_challenges, rate_limit_buckets, users, authorized_admins, members, groups CASCADE",
  );
  state.mailbox.clear();
  const groups = Array.from({ length: 10 }, (_, i) => ({
    id: randomUUID(),
    code: `G${i + 1}`,
    name: `Synthetic group ${i + 1}`,
  }));
  await fixture.group.createMany({ data: groups });
  const members = Array.from({ length: 26 }, (_, i) => ({
    id: randomUUID(),
    rosterKey: `synthetic-${i + 1}`,
    name: `Synthetic member ${i + 1}`,
    groupId: groups[i % 10].id,
  }));
  await fixture.member.createMany({ data: members });
  memberIds = members.map((m) => m.id);
  await fixture.authorizedAdmin.createMany({
    data: [1, 2, 3].map((slot) => ({
      slot,
      memberId: memberIds[slot - 1],
      emailNormalized: `admin${slot}@example.test`,
    })),
  });
});

afterAll(async () => {
  await db.$disconnect();
  await fixture.$disconnect();
  if (created) await owner.query(`DROP SCHEMA "${schema}" CASCADE`);
  await owner.end();
  vi.unstubAllEnvs();
});

it("AC-01/AC-12: dry-run checks eligibility and least privilege without prompting or writing", async () => {
  const read = vi.fn(async () => password);
  expect(await bootstrapAdmin(db, input, false, read)).toEqual({
    applied: false,
  });
  expect(read).not.toHaveBeenCalled();
  expect(await fixture.user.count()).toBe(0);
  expect(await fixture.auditEvent.count()).toBe(0);
  await expect(bootstrapAdmin(fixture, input, true, read)).rejects.toThrow(
    "restricted cfp_provisioning",
  );
  expect(read).not.toHaveBeenCalled();
});

it("AC-03/AC-12: creates approved, unverified account and audit atomically; only email OTP creates a session", async () => {
  const read = vi.fn(async () => password);
  await bootstrapAdmin(
    db,
    { ...input, email: " ADMIN1@EXAMPLE.TEST " },
    true,
    read,
  );
  expect(read).toHaveBeenCalledTimes(2);
  const user = await fixture.user.findUniqueOrThrow({
    where: { emailNormalized: input.email },
  });
  expect(user).toMatchObject({
    status: "approved",
    memberId: memberIds[0],
    emailVerifiedAt: null,
    reviewedBy: null,
  });
  expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  expect(await verifyPassword(password, user.passwordHash)).toBe(true);
  const audit = await fixture.auditEvent.findFirstOrThrow();
  expect(audit).toMatchObject({
    operation: "admin.bootstrap",
    actorKind: "operator",
    actorLabel: input.operator,
    actorUserId: null,
    entityId: user.id,
  });
  expect(JSON.stringify(audit)).not.toContain(password);
  expect(JSON.stringify(audit)).not.toContain(user.passwordHash);
  expect(await fixture.session.count()).toBe(0);
  expect(await fixture.otpChallenge.count()).toBe(0);
  const result = await login({ email: input.email, password }, "synthetic-ip");
  if (!("flow" in result))
    throw Error("Administrator must receive OTP challenge");
  expect(await fixture.session.count()).toBe(0);
  const session = await verifyOtp(
    result.flow,
    state.mailbox.get(input.email)!,
    "synthetic-ip",
    randomUUID(),
  );
  expect((await authority(fixture, session.sessionId, "admin")).isAdmin).toBe(
    true,
  );
  expect(
    (await fixture.user.findUniqueOrThrow({ where: { id: user.id } }))
      .emailVerifiedAt,
  ).not.toBeNull();
  const repeat = await login({ email: input.email, password }, "synthetic-ip");
  expect("session" in repeat && !!repeat.session).toBe(true);
  if (!("session" in repeat) || !repeat.session)
    throw Error("Verified administrator should log in without another OTP");
  expect(
    (await authority(fixture, repeat.session.sessionId, "admin")).isAdmin,
  ).toBe(true);
});

it("rejects unknown and invalid identities and empty operator labels before prompting", async () => {
  const read = vi.fn(async () => password);
  for (const candidate of [
    { ...input, email: "unknown@example.test" },
    { ...input, email: "invalid" },
    { ...input, operator: " " },
  ])
    await expect(bootstrapAdmin(db, candidate, true, read)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
  expect(await fixture.user.count()).toBe(0);
});

it.each(["email", "member", "suspended"])(
  "rejects existing %s conflicts without overwriting credentials",
  async (kind) => {
    const existing = await fixture.user.create({
      data: {
        id: randomUUID(),
        name: "Synthetic conflict",
        emailNormalized: kind === "member" ? "other@example.test" : input.email,
        memberId: kind === "email" ? memberIds[5] : memberIds[0],
        passwordHash: "unchanged-test-value",
        status: kind === "suspended" ? "suspended" : "approved",
        statusBeforeSuspension: kind === "suspended" ? "approved" : null,
      },
    });
    const read = vi.fn(async () => password);
    await expect(bootstrapAdmin(db, input, true, read)).rejects.toThrow(
      kind === "suspended" ? "Suspended" : "already uses",
    );
    expect(read).not.toHaveBeenCalled();
    expect(
      await fixture.user.findUnique({ where: { id: existing.id } }),
    ).toEqual(existing);
    expect(await fixture.auditEvent.count()).toBe(0);
  },
);

it("rejects repeated execution and concurrent bootstrap without creating duplicate accounts or audits", async () => {
  const outcomes = await Promise.allSettled([
    bootstrapAdmin(db, input, true, async () => password),
    bootstrapAdmin(db, input, true, async () => password),
  ]);
  expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await fixture.user.count()).toBe(1);
  expect(await fixture.auditEvent.count()).toBe(1);
  const read = vi.fn(async () => password);
  await expect(bootstrapAdmin(db, input, true, read)).rejects.toThrow(
    "already uses",
  );
  expect(read).not.toHaveBeenCalled();
});

it("rejects password mismatch, invalid length and cancellation without writes", async () => {
  await expect(
    bootstrapAdmin(
      db,
      input,
      true,
      vi
        .fn()
        .mockResolvedValueOnce(password)
        .mockResolvedValueOnce("different"),
    ),
  ).rejects.toThrow("do not match");
  for (const invalid of ["short", "x".repeat(129)])
    await expect(
      bootstrapAdmin(db, input, true, async () => invalid),
    ).rejects.toThrow("6 and 128");
  await expect(
    bootstrapAdmin(db, input, true, async () => {
      throw Error("cancelled");
    }),
  ).rejects.toThrow("cancelled");
  expect(await fixture.user.count()).toBe(0);
  expect(await fixture.auditEvent.count()).toBe(0);
});

it("rechecks identity after the password prompt", async () => {
  await expect(
    bootstrapAdmin(db, input, true, async () => {
      await fixture.authorizedAdmin.update({
        where: { slot: 1 },
        data: { memberId: memberIds[5] },
      });
      return password;
    }),
  ).rejects.toThrow("changed during password entry");
  expect(await fixture.user.count()).toBe(0);
});

it("rolls back user insertion when the audit write fails", async () => {
  await owner.query(
    "ALTER TABLE audit_events ADD CONSTRAINT reject_bootstrap_audit CHECK (operation <> 'admin.bootstrap')",
  );
  try {
    await expect(
      bootstrapAdmin(db, input, true, async () => password),
    ).rejects.toThrow();
    expect(await fixture.user.count()).toBe(0);
    expect(await fixture.auditEvent.count()).toBe(0);
  } finally {
    await owner.query(
      "ALTER TABLE audit_events DROP CONSTRAINT reject_bootstrap_audit",
    );
  }
});

it("provisioning role cannot create sessions, mutate finances or edit audit history", async () => {
  for (const statement of [
    `INSERT INTO "${schema}".sessions(id,user_id,kind,expires_at) VALUES(gen_random_uuid(),gen_random_uuid(),'full',now())`,
    `UPDATE "${schema}".transactions SET amount = 1`,
    `UPDATE "${schema}".audit_events SET actor_label = 'tampered'`,
    `DELETE FROM "${schema}".audit_events`,
  ])
    await expect(db.$executeRawUnsafe(statement)).rejects.toThrow(
      /permission denied/,
    );
});

it("exact provisioning comparison accepts order changes and rejects changed slot, email or member", async () => {
  const existing = await fixture.authorizedAdmin.findMany();
  expect(() =>
    assertAdminIdentityMatch(existing, [...existing].reverse()),
  ).not.toThrow();
  for (const change of [
    { slot: 4 },
    { emailNormalized: "other@example.test" },
    { memberId: memberIds[7] },
  ]) {
    expect(() =>
      assertAdminIdentityMatch(
        existing,
        existing.map((row, i) => (i === 0 ? { ...row, ...change } : row)),
      ),
    ).toThrow("exactly match");
  }
});

it("rejects an overprivileged provisioning role before collecting a password", async () => {
  await owner.query(`GRANT INSERT ON "${schema}".sessions TO cfp_provisioning`);
  const read = vi.fn(async () => password);
  try {
    await expect(bootstrapAdmin(db, input, true, read)).rejects.toThrow(
      "restricted cfp_provisioning",
    );
    expect(read).not.toHaveBeenCalled();
  } finally {
    await owner.query(
      `REVOKE INSERT ON "${schema}".sessions FROM cfp_provisioning`,
    );
  }
});
