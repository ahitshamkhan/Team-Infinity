import { describe, expect, it } from "vitest";
import {
  effectiveDueAt,
  extensionDateError,
  extensionStatusOf,
  hasPendingRequest,
  noticeVisibleTo,
  sortNotices,
  type NoticeLike,
} from "../src/server/services/notice-rules";

const notice = (over: Partial<NoticeLike> = {}): NoticeLike => ({
  audience: "everyone",
  fundId: null,
  archivedAt: null,
  dueAt: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
  ...over,
});
const viewer = (isAdmin: boolean, ...funds: string[]) => ({
  isAdmin,
  fundIds: new Set(funds),
});

describe("notice audience filtering", () => {
  it("shows everyone-notices to any member", () => {
    expect(noticeVisibleTo(notice(), viewer(false))).toBe(true);
  });
  it("shows fund notices only to members of that fund", () => {
    const n = notice({ audience: "fund_members", fundId: "f1" });
    expect(noticeVisibleTo(n, viewer(false, "f1"))).toBe(true);
    expect(noticeVisibleTo(n, viewer(false, "f2"))).toBe(false);
    expect(noticeVisibleTo(n, viewer(false))).toBe(false);
  });
  it("lets admins see every active audience", () => {
    const n = notice({ audience: "fund_members", fundId: "f1" });
    expect(noticeVisibleTo(n, viewer(true))).toBe(true);
  });
  it("hides archived notices from everybody, admins included", () => {
    const n = notice({ archivedAt: new Date() });
    expect(noticeVisibleTo(n, viewer(true))).toBe(false);
    expect(noticeVisibleTo(n, viewer(false))).toBe(false);
  });
  it("sorts by due date, undated last, then newest first", () => {
    const a = notice({ dueAt: new Date("2026-12-20T00:00:00Z") });
    const b = notice({ dueAt: new Date("2026-12-10T00:00:00Z") });
    const old = notice({ createdAt: new Date("2026-11-01T00:00:00Z") });
    const fresh = notice({ createdAt: new Date("2026-12-09T00:00:00Z") });
    expect(sortNotices([old, a, fresh, b])).toEqual([b, a, fresh, old]);
  });
});

describe("one pending request per member and fund", () => {
  const reqs = [
    { memberId: "m1", fundId: "f1", status: "pending" as const },
    { memberId: "m1", fundId: "f2", status: "rejected" as const },
    { memberId: "m2", fundId: "f1", status: "approved" as const },
  ];
  it("detects an existing pending request", () => {
    expect(hasPendingRequest(reqs, "m1", "f1")).toBe(true);
  });
  it("allows a new request after a decision or for another fund/member", () => {
    expect(hasPendingRequest(reqs, "m1", "f2")).toBe(false);
    expect(hasPendingRequest(reqs, "m2", "f1")).toBe(false);
    expect(hasPendingRequest(reqs, "m3", "f1")).toBe(false);
  });
});

describe("extension date rule", () => {
  const due = new Date("2026-12-31T00:00:00Z"); // 2026-12-31 in Karachi
  it("accepts a date after the due date within 60 days", () => {
    expect(extensionDateError("2027-01-15", due, "2026-12-22")).toBeNull();
    expect(extensionDateError("2027-03-01", due, "2026-12-22")).toBeNull();
  });
  it("rejects the due date itself, earlier dates, and more than 60 days", () => {
    expect(extensionDateError("2026-12-31", due, "2026-12-22")).not.toBeNull();
    expect(extensionDateError("2026-12-30", due, "2026-12-22")).not.toBeNull();
    expect(extensionDateError("2027-03-02", due, "2026-12-22")).not.toBeNull();
  });
  it("rejects past dates and funds without a due date", () => {
    expect(extensionDateError("2027-01-02", due, "2027-01-10")).not.toBeNull();
    expect(extensionDateError("2027-01-15", null, "2026-12-22")).not.toBeNull();
  });
});

describe("effective due date and extension status", () => {
  const due = new Date("2026-12-31T00:00:00Z");
  it("falls back to the fund due date", () => {
    expect(effectiveDueAt(due, [])).toBe(due.toISOString());
    expect(effectiveDueAt(null, [])).toBeNull();
  });
  it("uses the latest approved extension date", () => {
    expect(effectiveDueAt(due, ["2027-01-10", "2027-01-20"])).toBe(
      "2027-01-20T18:59:59.000Z",
    );
    expect(effectiveDueAt(null, ["2027-01-10"])).toBe("2027-01-10T18:59:59.000Z");
  });
  it("ranks pending over approved over the latest closed request", () => {
    const at = (d: string) => new Date(`2026-12-${d}T00:00:00Z`);
    expect(extensionStatusOf([])).toBeNull();
    expect(
      extensionStatusOf([
        { status: "approved", createdAt: at("01") },
        { status: "pending", createdAt: at("02") },
      ]),
    ).toBe("pending");
    expect(
      extensionStatusOf([
        { status: "rejected", createdAt: at("01") },
        { status: "approved", createdAt: at("02") },
      ]),
    ).toBe("approved");
    expect(
      extensionStatusOf([
        { status: "rejected", createdAt: at("01") },
        { status: "cancelled", createdAt: at("03") },
      ]),
    ).toBe("cancelled");
  });
});
