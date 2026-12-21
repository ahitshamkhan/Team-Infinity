import { describe, expect, it } from "vitest";
import {
  myNoticeStatus,
  noticeAppliesTo,
  noticeVisibleTo,
  sortNotices,
  uniqueFundName,
  type NoticeLike,
} from "../src/server/services/notice-rules";
import {
  daysBetween,
  dueStage,
  purchaseStage,
  reminderKey,
  stageTitle,
} from "../src/server/services/reminder-rules";
import { suggestPerPerson, upcomingCountdown } from "../src/lib/notice-format";

const notice = (over: Partial<NoticeLike> = {}): NoticeLike => ({
  audience: "everyone",
  fundId: null,
  archivedAt: null,
  dueAt: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
  ...over,
});
const viewer = (
  isAdmin: boolean,
  groupId: string | null,
  ...funds: string[]
) => ({
  isAdmin,
  groupId,
  fundIds: new Set(funds),
});

describe("audience and applies_to_me", () => {
  it("everyone applies to every member", () => {
    expect(noticeAppliesTo(notice(), viewer(false, "g1"))).toBe(true);
  });
  it("groups apply only to listed groups", () => {
    const n = notice({ audience: "groups", groupIds: ["g1", "g2"] });
    expect(noticeAppliesTo(n, viewer(false, "g2"))).toBe(true);
    expect(noticeAppliesTo(n, viewer(false, "g3"))).toBe(false);
    expect(noticeAppliesTo(n, viewer(false, null))).toBe(false);
  });
  it("a member of the linked fund is included even from another group", () => {
    const n = notice({ audience: "groups", groupIds: ["g1"], fundId: "f1" });
    expect(noticeAppliesTo(n, viewer(false, "g9", "f1"))).toBe(true);
  });
  it("fund_members need fund membership", () => {
    const n = notice({ audience: "fund_members", fundId: "f1" });
    expect(noticeAppliesTo(n, viewer(false, "g1", "f1"))).toBe(true);
    expect(noticeAppliesTo(n, viewer(false, "g1"))).toBe(false);
  });
  it("admins see everything active but applies_to_me ignores admin rights", () => {
    const n = notice({ audience: "groups", groupIds: ["g1"] });
    expect(noticeVisibleTo(n, viewer(true, "g5"))).toBe(true);
    expect(noticeAppliesTo(n, viewer(true, "g5"))).toBe(false);
    expect(noticeVisibleTo(n, viewer(false, "g5"))).toBe(false);
    expect(
      noticeVisibleTo({ ...n, archivedAt: new Date() }, viewer(true, "g1")),
    ).toBe(false);
  });
  it("sorts by purchase date before due date", () => {
    const a = notice({ purchaseAt: new Date("2026-12-20T00:00:00Z") });
    const b = notice({ dueAt: new Date("2026-12-10T00:00:00Z") });
    const none = notice();
    expect(sortNotices([none, a, b])).toEqual([b, a, none]);
  });
  it("derives my_status", () => {
    expect(myNoticeStatus(false, "10.00", null)).toBe("not_included");
    expect(myNoticeStatus(true, null, null)).toBe("not_included");
    expect(myNoticeStatus(true, "0.00", null)).toBe("paid");
    expect(myNoticeStatus(true, "10.00", "approved")).toBe("extended");
    expect(myNoticeStatus(true, "10.00", "pending")).toBe("owes");
    expect(myNoticeStatus(true, "10.00", null)).toBe("owes");
  });
});

describe("per-person suggestion", () => {
  it("splits exactly", () => {
    expect(suggestPerPerson("13000.00", 26)).toBe("500.00");
    expect(suggestPerPerson("100", 4)).toBe("25.00");
  });
  it("rounds up to the next cent so the total is covered", () => {
    expect(suggestPerPerson("100.00", 3)).toBe("33.34");
    expect(suggestPerPerson("0.01", 3)).toBe("0.01");
  });
  it("rejects unusable input", () => {
    expect(suggestPerPerson("", 3)).toBeNull();
    expect(suggestPerPerson("abc", 3)).toBeNull();
    expect(suggestPerPerson("0", 3)).toBeNull();
    expect(suggestPerPerson("100", 0)).toBeNull();
  });
});

describe("reminder stages", () => {
  it("fires 3 days before, on the day and once after", () => {
    expect(dueStage("2026-12-25", "2026-12-22")).toBe("d-3");
    expect(dueStage("2026-12-25", "2026-12-25")).toBe("d0");
    expect(dueStage("2026-12-25", "2026-12-26")).toBe("d+1");
  });
  it("is silent on other days, across month ends too", () => {
    for (const t of ["2026-12-21", "2026-12-23", "2026-12-24", "2026-12-27"])
      expect(dueStage("2026-12-25", t)).toBeNull();
    expect(dueStage("2027-01-01", "2026-12-29")).toBe("d-3");
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1);
  });
  it("purchase reminder is exactly one day before", () => {
    expect(purchaseStage("2026-12-23", "2026-12-22")).toBe("d-1");
    expect(purchaseStage("2026-12-23", "2026-12-23")).toBeNull();
    expect(purchaseStage("2026-12-24", "2026-12-22")).toBeNull();
  });
  it("builds a stable dedupe key that fits the column", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    const key = reminderKey("fund", id, id, "2026-12-25", "d+1");
    expect(key).toBe(`fund:${id}:${id}:2026-12-25:d+1`);
    expect(key.length).toBeLessThanOrEqual(120);
    expect(stageTitle("d+1", "Projector")).toBe("Overdue: Projector");
  });
});

describe("fund auto-naming", () => {
  it("uses the title when free", () => {
    expect(uniqueFundName("  Buy  chairs ", new Set())).toBe("Buy chairs");
  });
  it("adds (2), (3) when taken", () => {
    expect(uniqueFundName("Chairs", new Set(["Chairs"]))).toBe("Chairs (2)");
    expect(uniqueFundName("Chairs", new Set(["Chairs", "Chairs (2)"]))).toBe(
      "Chairs (3)",
    );
  });
  it("keeps names within 80 characters", () => {
    const long = "x".repeat(120);
    const first = uniqueFundName(long, new Set());
    expect(first).toHaveLength(80);
    const second = uniqueFundName(long, new Set([first]));
    expect(second).toHaveLength(80);
    expect(second.endsWith(" (2)")).toBe(true);
  });
});

describe("dashboard countdown", () => {
  const now = new Date("2026-12-22T05:00:00Z"); // 10:00 Karachi
  it("shows days and hours", () => {
    expect(upcomingCountdown("2026-12-24T09:00:00Z", now)?.text).toBe(
      "in 2 days 4 h",
    );
  });
  it("shows the time for today and Overdue after", () => {
    expect(upcomingCountdown("2026-12-22T10:00:00Z", now)?.text).toBe(
      "Today 3:00 PM",
    );
    expect(upcomingCountdown("2026-12-22T04:00:00Z", now)).toEqual({
      text: "Overdue",
      overdue: true,
    });
  });
});
