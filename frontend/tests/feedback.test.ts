import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string };
type Where = Record<string, unknown>;

/** Minimal in-memory stand-in for the Prisma client used by feedback.ts. */
function fakeDb() {
  const users = new Map<string, Row>();
  const sessions = new Map<string, Row>();
  const admins: { slot: number; memberId: string; emailNormalized: string }[] =
    [];
  const feedback: Row[] = [];
  const notifications: Row[] = [];
  const audits: Row[] = [];
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([k, v]) => row[k] === v);
  const withUser = (r: Row) => ({
    ...r,
    user: { name: users.get(r.userId as string)!.name },
  });
  return {
    users,
    sessions,
    admins,
    feedbackRows: feedback,
    notifications,
    audits,
    $transaction: (work: Promise<unknown>[]) => Promise.all(work),
    session: {
      findUnique: async ({ where }: { where: Where }) => {
        const s = sessions.get(where.id as string);
        return s
          ? { ...s, user: { ...users.get(s.userId as string)!, avatar: null } }
          : null;
      },
    },
    authorizedAdmin: {
      findMany: async ({ where }: { where: { slot: number } }) =>
        admins.filter((a) => a.slot === where.slot),
      findFirst: async ({ where }: { where: { OR: Where[] } }) =>
        admins.find((a) =>
          where.OR.some((w) =>
            Object.entries(w).every(([k, v]) => a[k as keyof typeof a] === v),
          ),
        ) ?? null,
    },
    user: {
      findMany: async ({ where }: { where: { status: string; OR: Where[] } }) =>
        [...users.values()].filter(
          (u) =>
            u.status === where.status && where.OR.some((w) => matches(u, w)),
        ),
    },
    feedback: {
      create: async ({ data }: { data: Row }) => {
        const row = {
          status: "new",
          reply: null,
          repliedBy: null,
          repliedAt: null,
          senderHiddenAt: null,
          createdAt: new Date(),
          version: 1,
          ...data,
        };
        feedback.push(row);
        return row;
      },
      count: async ({ where }: { where: Where }) =>
        feedback.filter((r) => matches(r, where)).length,
      findMany: async ({
        where,
        skip,
        take,
      }: {
        where: Where;
        skip: number;
        take: number;
      }) =>
        feedback
          .filter((r) => matches(r, where))
          .slice(skip, skip + take)
          .map(withUser),
      findUnique: async ({ where }: { where: Where }) => {
        const row = feedback.find((r) => r.id === where.id);
        return row ? withUser(row) : null;
      },
      findFirst: async ({ where }: { where: Where }) =>
        feedback.find((r) => matches(r, where)) ?? null,
      update: async ({ where, data }: { where: Where; data: Where }) => {
        const row = feedback.find((r) => r.id === where.id)!;
        Object.assign(row, data, {
          version: (row.version as number) + (data.version ? 1 : 0),
        });
        return withUser(row);
      },
    },
    notification: {
      createMany: async ({
        data,
        skipDuplicates,
      }: {
        data: Row[];
        skipDuplicates: boolean;
      }) => {
        for (const n of data) {
          if (notifications.some((o) => o.dedupeKey === n.dedupeKey)) {
            if (skipDuplicates) continue;
            throw new Error("Unique constraint failed");
          }
          notifications.push(n);
        }
      },
    },
    auditEvent: {
      create: async ({ data }: { data: Row }) => void audits.push(data),
    },
  };
}

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  limit: vi.fn(),
}));
vi.mock("../src/server/db/mutation", () => ({
  mutate: (work: (tx: unknown) => Promise<unknown>) => work(state.db),
}));
vi.mock("../src/server/db/prisma", () => ({ getPrisma: () => state.db }));
vi.mock("../src/server/auth/rate-limit", async (original) => ({
  ...(await original<typeof import("../src/server/auth/rate-limit")>()),
  checkRateLimit: state.limit,
}));

import { NextRequest } from "next/server";
import { RATE_LIMITS } from "../src/server/auth/rate-limit";
import type { Context } from "../src/server/http";
import { noticesApi } from "../src/server/notices-api";
import { notify } from "../src/server/services/notifications";
import {
  sendFeedbackSchema,
  updateFeedbackSchema,
} from "../src/server/services/feedback";
import { parseResponse } from "../src/lib/response-schemas";
import { safeNotificationLink } from "../src/lib/notice-format";

const SECRET = "Synthetic private message text";
const REPLY = "Synthetic private reply text";
let db: ReturnType<typeof fakeDb>;
let alice: string;
let bob: string;
let admin: string;
let groupAdmin: string;

function person(name: string, slot?: number) {
  const userId = randomUUID();
  const memberId = randomUUID();
  const emailNormalized = `${name.toLowerCase()}@example.test`;
  db.users.set(userId, {
    id: userId,
    name,
    memberId,
    emailNormalized,
    status: "approved",
    emailVerifiedAt: new Date(),
  });
  if (slot) db.admins.push({ slot, memberId, emailNormalized });
  const session = randomUUID();
  db.sessions.set(session, {
    id: session,
    userId,
    kind: "full",
    revokedAt: null,
    adminOtpAt: slot ? new Date() : null,
    expiresAt: new Date(Date.now() + 3600000),
  });
  return session;
}
const userOf = (session: string) => db.sessions.get(session)!.userId as string;

/** Calls the real route table and checks each answer against the client contract. */
async function call(
  session: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
) {
  const request = new NextRequest(`http://localhost/api/v1/${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const c: Context = {
    request,
    requestId: randomUUID(),
    sessionId: session,
    ip: "test",
  };
  const response = await noticesApi(c, path.split("?")[0]);
  return {
    status: response!.status,
    body: parseResponse(`/${path}`, method, await response!.json()) as Record<
      string,
      unknown
    > & { items: Record<string, unknown>[] },
  };
}
const send = (session: string, message = SECRET) =>
  call(session, "POST", "me/feedback", { category: "suggestion", message });

beforeEach(() => {
  db = fakeDb();
  state.db = db;
  state.limit.mockReset();
  state.limit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  alice = person("Alice");
  bob = person("Bob");
  admin = person("Admin", 1);
  groupAdmin = person("Second", 2);
});

describe("feedback validation", () => {
  const ok = { category: "problem", message: "  Hello there  " };
  it("trims the message and accepts each category", () => {
    for (const category of ["suggestion", "problem", "other"])
      expect(sendFeedbackSchema.parse({ ...ok, category })).toEqual({
        category,
        message: "Hello there",
      });
  });
  it("limits the trimmed message to 5-1000 characters", () => {
    const valid = (message: string) =>
      sendFeedbackSchema.safeParse({ ...ok, message }).success;
    expect(valid("12345")).toBe(true);
    expect(valid(" 1234 ")).toBe(false);
    expect(valid("x".repeat(1000))).toBe(true);
    expect(valid("x".repeat(1001))).toBe(false);
    // Three emoji are six UTF-16 units but three characters in PostgreSQL.
    expect(valid("😀😀😀")).toBe(false);
  });
  it("rejects unknown categories and extra fields such as user_id", () => {
    expect(
      sendFeedbackSchema.safeParse({ ...ok, category: "praise" }).success,
    ).toBe(false);
    expect(
      sendFeedbackSchema.safeParse({ ...ok, user_id: randomUUID() }).success,
    ).toBe(false);
  });
  it("requires a known status and a version for updates", () => {
    const update = { status: "done", expected_version: 1 };
    expect(updateFeedbackSchema.safeParse(update).success).toBe(true);
    for (const bad of [
      { status: "closed" },
      { expected_version: undefined },
      { reply: "x".repeat(501) },
      { user_id: randomUUID() },
    ])
      expect(
        updateFeedbackSchema.safeParse({ ...update, ...bad }).success,
      ).toBe(false);
  });
});

describe("member feedback", () => {
  it("takes the sender from the session", async () => {
    expect((await send(alice)).status).toBe(201);
    expect(db.feedbackRows[0].userId).toBe(userOf(alice));
    await expect(
      call(alice, "POST", "me/feedback", {
        category: "other",
        message: SECRET,
        user_id: userOf(bob),
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(db.feedbackRows).toHaveLength(1);
  });
  it("never lists another member's feedback", async () => {
    await send(alice);
    await send(bob, "Bob's own message");
    const mine = await call(bob, "GET", "me/feedback");
    expect(mine.body.total).toBe(1);
    expect(mine.body.items[0].message).toBe("Bob's own message");
    await expect(
      call(bob, "GET", `me/feedback?user_id=${userOf(alice)}`),
    ).rejects.toMatchObject({ name: "ZodError" });
  });
  it("allows 10 messages per hour per account", async () => {
    expect(RATE_LIMITS.feedbackWrite.account).toMatchObject({
      maxCount: 10,
      windowSeconds: 3600,
    });
    state.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    await expect(send(alice)).rejects.toMatchObject({ status: 429 });
    expect(state.limit).toHaveBeenCalledWith(
      RATE_LIMITS.feedbackWrite.account,
      userOf(alice),
    );
    expect(db.feedbackRows).toHaveLength(0);
  });
});

describe("administrator feedback", () => {
  it("answers 403 to a member on both admin routes", async () => {
    await send(alice);
    await expect(call(alice, "GET", "admin/feedback")).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      call(alice, "POST", `admin/feedback/${db.feedbackRows[0].id}/update`, {
        status: "done",
        expected_version: 1,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.feedbackRows[0]).toMatchObject({ status: "new", version: 1 });
  });
  it("filters by status, pages, and includes the sender name", async () => {
    for (let i = 0; i < 3; i++) await send(alice, `Message number ${i}`);
    db.feedbackRows[2].status = "done";
    const page = await call(
      admin,
      "GET",
      "admin/feedback?status=new&page=2&page_size=1",
    );
    expect(page.body).toMatchObject({ total: 2, page: 2, page_size: 1 });
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0]).toMatchObject({
      user_name: "Alice",
      message: "Message number 1",
    });
    expect((await call(admin, "GET", "admin/feedback")).body.total).toBe(3);
  });
  it("rejects a stale version without changing anything", async () => {
    await send(alice);
    const path = `admin/feedback/${db.feedbackRows[0].id}/update`;
    const body = { status: "reviewing", expected_version: 1 };
    expect((await call(admin, "POST", path, body)).body.version).toBe(2);
    await expect(
      call(admin, "POST", path, { ...body, status: "done" }),
    ).rejects.toMatchObject({ status: 409, code: "STALE_VERSION" });
    expect(db.feedbackRows[0]).toMatchObject({
      status: "reviewing",
      version: 2,
    });
  });
  it("sets, keeps and removes the three reply columns together", async () => {
    await send(alice);
    const row = db.feedbackRows[0];
    const path = `admin/feedback/${row.id}/update`;
    await call(admin, "POST", path, {
      status: "reviewing",
      reply: REPLY,
      expected_version: 1,
    });
    expect(row).toMatchObject({ reply: REPLY, repliedBy: userOf(admin) });
    expect(row.repliedAt).toBeInstanceOf(Date);
    await call(admin, "POST", path, { status: "done", expected_version: 2 });
    expect(row).toMatchObject({ reply: REPLY, repliedBy: userOf(admin) });
    await call(admin, "POST", path, {
      status: "done",
      reply: " ",
      expected_version: 3,
    });
    expect(row).toMatchObject({
      reply: null,
      repliedBy: null,
      repliedAt: null,
    });
  });
  it("keeps the message and reply text out of audits and notifications", async () => {
    await send(alice);
    await call(
      admin,
      "POST",
      `admin/feedback/${db.feedbackRows[0].id}/update`,
      {
        status: "done",
        reply: REPLY,
        expected_version: 1,
      },
    );
    expect(db.audits.map((a) => a.operation)).toEqual([
      "feedback.send",
      "feedback.update",
    ]);
    const stored = JSON.stringify([db.audits, db.notifications]);
    expect(stored).not.toContain(SECRET);
    expect(stored).not.toContain(REPLY);
  });
});

describe("hiding own feedback", () => {
  const hide = (session: string, id: string) =>
    call(session, "POST", `me/feedback/${id}/hide`, {});
  it("hides only the caller's own row, and repeating it is harmless", async () => {
    await send(alice);
    await send(bob);
    const [mine, other] = db.feedbackRows;
    await expect(hide(alice, other.id)).rejects.toMatchObject({ status: 404 });
    await expect(hide(admin, mine.id)).rejects.toMatchObject({ status: 404 });
    expect(other.senderHiddenAt).toBeNull();
    expect(mine.senderHiddenAt).toBeNull();

    expect((await hide(alice, mine.id)).status).toBe(200);
    const first = mine.senderHiddenAt;
    expect(first).toBeInstanceOf(Date);
    expect((await hide(alice, mine.id)).status).toBe(200);
    expect(mine.senderHiddenAt).toBe(first);
    expect(
      db.audits.filter((a) => a.operation === "feedback.hide"),
    ).toHaveLength(1);
    expect((await call(alice, "GET", "me/feedback")).body.total).toBe(0);
    expect((await call(bob, "GET", "me/feedback")).body.total).toBe(1);
    expect(db.feedbackRows).toHaveLength(2);
  });
  it("still shows the row to the super admin, without notifying the sender", async () => {
    await send(alice);
    const { id } = db.feedbackRows[0];
    await hide(alice, id);
    db.notifications.length = 0;
    const inbox = await call(admin, "GET", "admin/feedback");
    expect(inbox.body.items[0]).toMatchObject({
      message: SECRET,
      hidden_by_sender: true,
      version: 1,
    });
    const saved = await call(admin, "POST", `admin/feedback/${id}/update`, {
      status: "done",
      reply: REPLY,
      expected_version: 1,
    });
    expect(saved.body).toMatchObject({ status: "done", version: 2 });
    expect(db.notifications).toHaveLength(0);
  });
  it("keeps the inbox closed to group admins", async () => {
    await expect(
      call(groupAdmin, "GET", "admin/feedback"),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("feedback notifications", () => {
  it("notifies only the super admin, once per new feedback", async () => {
    await send(alice);
    expect(db.notifications.map((n) => n.userId)).toEqual([userOf(admin)]);
    for (const n of db.notifications)
      expect(n).toMatchObject({
        type: "feedback_new",
        link: "/admin/feedback",
      });
    // Repeating the same rows adds nothing.
    await notify(db as never, db.notifications.slice() as never);
    expect(db.notifications).toHaveLength(1);
    await send(alice);
    expect(db.notifications).toHaveLength(2);
  });
  it("notifies the sender once per changed version", async () => {
    await send(alice);
    db.notifications.length = 0;
    const id = db.feedbackRows[0].id;
    const path = `admin/feedback/${id}/update`;
    await call(admin, "POST", path, {
      status: "reviewing",
      expected_version: 1,
    });
    await call(admin, "POST", path, {
      status: "reviewing",
      reply: REPLY,
      expected_version: 2,
    });
    // Nothing changed: no new version, audit or notification.
    await call(admin, "POST", path, {
      status: "reviewing",
      reply: REPLY,
      expected_version: 3,
    });
    expect(db.feedbackRows[0].version).toBe(3);
    expect(db.audits).toHaveLength(3);
    expect(db.notifications.map((n) => n.dedupeKey)).toEqual([
      `fb-upd:${id}:2`,
      `fb-upd:${id}:3`,
    ]);
    for (const n of db.notifications)
      expect(n).toMatchObject({
        type: "feedback_reply",
        userId: userOf(alice),
        link: "/feedback",
      });
  });
  it("links to pages the notification list will open", () => {
    expect(safeNotificationLink("/feedback")).toBe("/feedback");
    expect(safeNotificationLink("/admin/feedback")).toBe("/admin/feedback");
  });
});
