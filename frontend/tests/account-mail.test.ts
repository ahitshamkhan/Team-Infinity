import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.stubEnv("DATABASE_URL", "postgresql://unused:unused@localhost/unused");
vi.stubEnv("JWT_SECRET", "j".repeat(32));
vi.stubEnv("CSRF_HMAC_KEY", "c".repeat(32));
vi.stubEnv("RATE_LIMIT_HMAC_KEY", "r".repeat(32));
vi.stubEnv("PUBLIC_ORIGIN", "http://localhost:3000");
vi.stubEnv("COOKIE_SECURE", "false");

import {
  sendApprovedEmail,
  sendNewRequestEmail,
} from "../src/server/services/account-mail";

const applicant = { name: "Ada", email: "ada@example.com" };
const db = (
  slot: unknown = { slot: 1, emailNormalized: "boss@example.com" },
) => {
  const calls: unknown[] = [];
  return {
    calls,
    db: {
      authorizedAdmin: {
        findUnique: async (a: unknown) => (calls.push(a), slot),
      },
      user: {
        findFirst: async (a: { where: { emailNormalized: string } }) => ({
          emailNormalized: a.where.emailNormalized,
        }),
      },
    } as never,
  };
};
describe("account emails", () => {
  it("sends the request email only to the slot 1 admin", async () => {
    const mailer = vi.fn(async () => ({ sent: 1, failed: 0 }));
    const d = db();
    await sendNewRequestEmail(applicant, d.db, mailer, "https://x.test");
    expect(d.calls).toEqual([{ where: { slot: 1 } }]);
    expect(mailer).toHaveBeenCalledTimes(1);
    const [to, subject, text] = mailer.mock.calls[0] as unknown as string[];
    expect(to).toEqual(["boss@example.com"]);
    expect(subject).toBe("New account request");
    expect(text).toContain("Ada");
    expect(text).toContain("ada@example.com");
    expect(text).toContain("https://x.test/admin/approvals");
  });
  it("sends nothing when slot 1 is missing", async () => {
    const mailer = vi.fn();
    await sendNewRequestEmail(applicant, db(null).db, mailer);
    expect(mailer).not.toHaveBeenCalled();
  });
  it("sends the approval email to the applicant", async () => {
    const mailer = vi.fn(async () => ({ sent: 1, failed: 0 }));
    await sendApprovedEmail(applicant, mailer, "https://x.test");
    const [to, subject, text] = mailer.mock.calls[0] as unknown as string[];
    expect(to).toEqual(["ada@example.com"]);
    expect(subject).toBe("Your account is approved");
    expect(text).toContain("Hello Ada");
    expect(text).toContain("You can now sign in");
    expect(text).toContain("https://x.test/login");
  });
  it("a mail failure neither throws nor logs addresses", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = vi.fn(async () => {
      throw new Error("smtp down for ada@example.com");
    });
    await expect(
      sendNewRequestEmail(applicant, db().db, failing),
    ).resolves.toBeUndefined();
    await expect(
      sendApprovedEmail(applicant, failing),
    ).resolves.toBeUndefined();
    expect(JSON.stringify(log.mock.calls)).not.toContain("example.com");
    log.mockRestore();
  });
  it("only registration verification and approval send mail", () => {
    const src = readFileSync("src/server/services/identity.ts", "utf8");
    const fn = (name: string) => {
      const start = src.indexOf(`export async function ${name}`);
      const next = src.indexOf("\nexport ", start + 1);
      return src.slice(start, next < 0 ? undefined : next);
    };
    expect(fn("verifyOtp")).toContain("sendNewRequestEmail");
    expect(fn("verifyOtp")).toContain("if (applicant)");
    expect(fn("reviewUser")).toContain("sendApprovedEmail");
    expect(fn("reviewUser")).toContain('action === "approve"');
    for (const name of ["login", "resetPassword", "recover", "changePassword"])
      expect(fn(name)).not.toMatch(/sendNewRequestEmail|sendApprovedEmail/);
  });
});
