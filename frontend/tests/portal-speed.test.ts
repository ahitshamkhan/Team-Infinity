import { afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "../src/generated/prisma/client";

vi.stubEnv("DATABASE_URL", "postgresql://unused:unused@localhost/unused");
vi.stubEnv("JWT_SECRET", "j".repeat(32));
vi.stubEnv("CSRF_HMAC_KEY", "c".repeat(32));
vi.stubEnv("RATE_LIMIT_HMAC_KEY", "r".repeat(32));
vi.stubEnv("PUBLIC_ORIGIN", "http://localhost:3000");
vi.stubEnv("COOKIE_SECURE", "false");

import {
  authorized,
  permit,
  type Access,
  type Context,
} from "../src/server/http";
import { authority } from "../src/server/services/identity";
import { groupView, groupViews } from "../src/server/services/finance";
import {
  clearReadCache,
  knownUserId,
  readCacheGet,
  readCacheKey,
  readCacheSet,
  cacheGeneration,
} from "../src/lib/read-cache";
import { api } from "../src/lib/api";

const access = (admin: boolean, kind = "full") =>
  ({
    session: { kind },
    user: { id: "u" },
    isAdmin: admin,
  }) as unknown as Access;

describe("stored access result", () => {
  it("refuses a member on admin permission without querying", async () => {
    const c = { sessionId: "s", access: access(false) } as unknown as Context;
    await expect(authorized(c, "admin")).rejects.toMatchObject({ status: 403 });
    await expect(authorized(c, "member")).resolves.toBe(c.access);
    await expect(authorized(c, "self")).resolves.toBe(c.access);
  });
  it("lets an admin through and limits status sessions to self", async () => {
    expect(permit(access(true), "admin")).toBeTruthy();
    expect(() => permit(access(false, "status"), "member")).toThrow();
    expect(permit(access(false, "status"), "self")).toBeTruthy();
  });
  it("needs a session", async () => {
    await expect(authorized({} as Context, "self")).rejects.toMatchObject({
      status: 401,
    });
  });
});

describe("authority refuses bad sessions", () => {
  const tx = (session: unknown) =>
    ({
      session: { findUnique: async () => session },
      authorizedAdmin: { findFirst: async () => null },
    }) as never;
  const base = {
    kind: "full",
    revokedAt: null,
    adminOtpAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    user: {
      status: "approved",
      emailVerifiedAt: new Date(),
      memberId: "m",
      emailNormalized: "a@b.c",
    },
  };
  it("accepts a valid session", async () =>
    expect((await authority(tx(base), "s", "member")).isAdmin).toBe(false));
  it("refuses a suspended user", async () =>
    await expect(
      authority(
        tx({ ...base, user: { ...base.user, status: "suspended" } }),
        "s",
        "self",
      ),
    ).rejects.toMatchObject({ status: 401 }));
  it("refuses an expired session", async () =>
    await expect(
      authority(
        tx({ ...base, expiresAt: new Date(Date.now() - 1000) }),
        "s",
        "self",
      ),
    ).rejects.toMatchObject({ status: 401 }));
});

describe("groupViews", () => {
  const groups = [
    { id: "g1", code: "A", name: "Alpha", version: 2, _count: { members: 3 } },
    { id: "g2", code: "B", name: "Beta", version: 1, _count: { members: 0 } },
  ];
  const sums = [
    {
      groupId: "g1",
      kind: "deposit",
      _sum: { amount: new Prisma.Decimal("10.5") },
    },
    {
      groupId: "g1",
      kind: "expense",
      _sum: { amount: new Prisma.Decimal("4") },
    },
  ];
  const tx = {
    group: {
      findMany: async () => groups,
      findUnique: async ({ where }: { where: { id: string } }) =>
        groups.find((g) => g.id === where.id) ?? null,
    },
    transaction: {
      groupBy: async ({
        by,
        where,
      }: {
        by: string[];
        where: { groupId: unknown };
      }) =>
        by.length === 2
          ? sums
          : sums
              .filter((s) => s.groupId === where.groupId)
              .map((s) => ({ kind: s.kind, _sum: s._sum })),
    },
  } as never;
  it("matches the per-group output, including a group with no transactions", async () => {
    const old = await Promise.all(groups.map((g) => groupView(tx, g.id)));
    const next = await groupViews(tx);
    expect(next).toEqual(old);
    expect(next[1]).toMatchObject({
      contribution: "0.00",
      expenditure: "0.00",
      member_count: 0,
    });
  });
});

describe("read cache clearing", () => {
  afterEach(() => vi.unstubAllGlobals());
  const fill = () => {
    readCacheSet(
      readCacheKey("u1", "overview", undefined, {}),
      "u1",
      { x: 1 },
      cacheGeneration(),
    );
  };
  it("stores and returns entries", () => {
    clearReadCache();
    fill();
    expect(knownUserId()).toBe("u1");
    expect(
      readCacheGet(readCacheKey("u1", "overview", undefined, {})),
    ).toBeTruthy();
  });
  it("is cleared by logout", async () => {
    fill();
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("/auth/csrf")
        ? new Response(JSON.stringify({ csrf_token: "t" }), { status: 200 })
        : new Response(null, { status: 204 }),
    );
    await api("/auth/logout", { method: "POST", body: "{}" });
    expect(knownUserId()).toBeNull();
    expect(
      readCacheGet(readCacheKey("u1", "overview", undefined, {})),
    ).toBeUndefined();
  });
  it("is cleared by 401 and 403", async () => {
    for (const status of [401, 403]) {
      fill();
      vi.stubGlobal("fetch", async () => new Response("{}", { status }));
      await expect(api("/members")).rejects.toMatchObject({ status });
      expect(knownUserId()).toBeNull();
    }
  });
  it("ignores a read that began before a clear", () => {
    const started = cacheGeneration();
    clearReadCache();
    readCacheSet("k", "u1", 1, started);
    expect(readCacheGet("k")).toBeUndefined();
  });
});
