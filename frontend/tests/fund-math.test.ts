import { describe, expect, it } from "vitest";
import { Prisma } from "../src/generated/prisma/client";
import { fundMembersSchema } from "../src/server/services/funds";
import {
  computeFundTable,
  expectedTotal,
  owedAmount,
  peopleCsv,
  stillToCollect,
  summaryCsv,
  type FundInput,
} from "../src/server/services/fund-math";

const D = (s: string) => new Prisma.Decimal(s);
const roster = ["Ali", "Bilal", "Chand", "Dawood"].map((name, i) => ({
  id: `m${i + 1}`,
  name,
}));
const fund = (
  over: Partial<FundInput> & { id: string; name: string },
): FundInput => ({
  perPersonAmount: null,
  appliesTo: "none",
  inSummary: true,
  sortOrder: 0,
  dueAt: null,
  status: "open",
  version: 1,
  selectedMemberIds: [],
  ...over,
});
const first = fund({
  id: "f1",
  name: "First",
  perPersonAmount: D("250"),
  appliesTo: "everyone",
  sortOrder: 1,
});
const fourth = fund({
  id: "f4",
  name: "Fourth",
  perPersonAmount: D("6000"),
  appliesTo: "selected",
  selectedMemberIds: ["m1", "m2"],
  sortOrder: 2,
});
const extra = fund({ id: "fx", name: "Extra", inSummary: false, sortOrder: 3 });

describe("fund member list input", () => {
  const member = "00000000-0000-4000-8000-000000000001";
  it("requires expected_version and rejects unknown keys", () => {
    expect(fundMembersSchema.safeParse({ member_ids: [member] }).success).toBe(
      false,
    );
    expect(
      fundMembersSchema.safeParse({ member_ids: [member], expected_version: 0 })
        .success,
    ).toBe(false);
    expect(
      fundMembersSchema.safeParse({ member_ids: [member], expected_version: 2 })
        .success,
    ).toBe(true);
    expect(
      fundMembersSchema.safeParse({
        member_ids: [],
        expected_version: 1,
        extra: 1,
      }).success,
    ).toBe(false);
  });
});

describe("pure fund maths", () => {
  it("expected total is per-person x members, null without an amount or for none", () => {
    expect(expectedTotal(D("250"), "everyone", 4)?.toFixed(2)).toBe("1000.00");
    expect(expectedTotal(null, "everyone", 4)).toBeNull();
    expect(expectedTotal(D("0"), "everyone", 4)).toBeNull();
    expect(expectedTotal(D("250"), "none", 4)).toBeNull();
  });
  it("still to collect never goes below zero; owed is max(0, ...)", () => {
    expect(stillToCollect(D("100"), D("150"))?.toFixed(2)).toBe("0.00");
    expect(stillToCollect(null, D("5"))).toBeNull();
    expect(owedAmount(D("250"), D("300")).toFixed(2)).toBe("0.00");
    expect(owedAmount(D("250"), D("100.50")).toFixed(2)).toBe("149.50");
  });

  it("allows a negative balance when spending exceeds collection", () => {
    const t = computeFundTable({
      funds: [first],
      roster,
      deposits: [{ fundId: "f1", memberId: "m1", amount: D("250") }],
      expenses: [{ fundId: "f1", amount: D("400.25") }],
    });
    expect(t.funds[0].balance_left).toBe("-150.25");
    expect(t.funds[0].still_to_collect).toBe("750.00");
    expect(t.totals.balance_left).toBe("-150.25");
  });

  it("selected fund counts only its members; non-members get null", () => {
    const t = computeFundTable({
      funds: [first, fourth],
      roster,
      deposits: [{ fundId: "f4", memberId: "m1", amount: D("6000") }],
      expenses: [],
    });
    const row = t.funds.find((f) => f.id === "f4")!;
    expect(row.member_count).toBe(2);
    expect(row.expected_total).toBe("12000.00");
    expect(row.still_to_collect).toBe("6000.00");
    const byId = Object.fromEntries(t.people.map((p) => [p.member_id, p]));
    expect(byId.m1.owed.f4).toBe("0.00"); // paid
    expect(byId.m2.owed.f4).toBe("6000.00");
    expect(byId.m3.owed.f4).toBeNull(); // not part of the fund
    expect(byId.m3.still_owed).toBe("250.00"); // only the everyone fund
    expect(byId.m2.still_owed).toBe("6250.00");
  });

  it("an 'everyone' fund covers the whole roster; 'none' covers nobody", () => {
    const t = computeFundTable({
      funds: [first, extra],
      roster,
      deposits: [],
      expenses: [],
    });
    expect(t.funds.find((f) => f.id === "f1")!.member_count).toBe(4);
    expect(t.funds.find((f) => f.id === "fx")!.member_count).toBe(0);
    expect(t.funds.find((f) => f.id === "fx")!.expected_total).toBeNull();
    expect(t.people[0].owed.fx).toBeNull();
  });

  it("keeps extra payments and fund-less transactions outside the summary but reconciled", () => {
    const deposits = [
      { fundId: "f1", memberId: "m1", amount: D("250") },
      { fundId: "fx", memberId: "m2", amount: D("500") }, // extra fund, not in summary
      { fundId: null, memberId: "m3", amount: D("75.50") }, // no fund
    ];
    const expenses = [
      { fundId: "f1", amount: D("100") },
      { fundId: "fx", amount: D("20") },
      { fundId: null, amount: D("5") },
    ];
    const t = computeFundTable({
      funds: [first, extra],
      roster,
      deposits,
      expenses,
    });
    expect(t.totals.collected).toBe("250.00");
    expect(t.totals.spent).toBe("100.00");
    expect(t.outside_summary).toEqual({
      collected: "575.50",
      spent: "25.00",
      balance_left: "550.50",
    });
    // Whole ledger still reconciles: 825.50 deposited, 125.00 spent.
    const all = D(t.totals.collected).plus(t.outside_summary.collected);
    expect(all.toFixed(2)).toBe("825.50");
    expect(
      D(t.totals.balance_left).plus(t.outside_summary.balance_left).toFixed(2),
    ).toBe("700.50");
    // total_paid counts every deposit, in any fund or none.
    expect(t.people.find((p) => p.member_id === "m3")!.total_paid).toBe(
      "75.50",
    );
    expect(t.people.find((p) => p.member_id === "m2")!.total_paid).toBe(
      "500.00",
    );
  });

  it("exports Excel-style CSV headings and guards formula injection", () => {
    const evil = fund({
      id: "fe",
      name: "=SUM(A1)",
      sortOrder: 9,
      perPersonAmount: D("10"),
      appliesTo: "everyone",
    });
    const t = computeFundTable({
      funds: [first, evil],
      roster,
      deposits: [],
      expenses: [],
    });
    const summary = summaryCsv(t).replace("\uFEFF", "").split("\r\n");
    expect(summary[0]).toBe(
      "Fund / Collection,Per-person amount,Applies to,Expected total,Collected,Still to collect,Spent,Balance left",
    );
    expect(summary[2]).toMatch(/^'=SUM\(A1\)/);
    expect(summary.at(-2)).toMatch(/^TOTAL,/);
    expect(peopleCsv(t).replace("\uFEFF", "").split("\r\n")[0]).toBe(
      "Name,First,'=SUM(A1),Total Paid,Still Owed",
    );
  });
});
