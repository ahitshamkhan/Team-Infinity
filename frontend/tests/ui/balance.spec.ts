import { test, expect, type Page } from "@playwright/test";
import {
  fixtureAdminBalances,
  fixtureData,
  fixtureMyBalance,
  fixtureProfile as expiredFixtureProfile,
} from "../../src/dev/fixtures";
const fixtureProfile = {
  ...expiredFixtureProfile,
  session_expires_at: new Date(Date.now() + 3600000).toISOString(),
};

/** Synthetic API. Returns the balance reads and every write the page makes. */
async function serve(page: Page, role: "admin" | "member") {
  const reads: string[] = [];
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const pageOf = <T>(items: T[]) => ({
    items,
    total: items.length,
    page: 1,
    page_size: 25,
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    if (route.request().method() !== "GET") {
      writes.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({
        status: 201,
        json: fixtureData.transactions.items.find((t) => t.kind === "expense"),
      });
    }
    if (path.includes("balance")) reads.push(path);
    const responses: Record<string, unknown> = {
      "/auth/me": {
        ...fixtureProfile,
        role,
        admin_role: role === "admin" ? "super" : null,
      },
      "/auth/csrf": { csrf_token: "synthetic-csrf" },
      "/finance/summary": fixtureData.summary,
      "/members": pageOf(fixtureData.members),
      "/groups": fixtureData.groups,
      "/transactions": fixtureData.transactions,
      "/me/balance": fixtureMyBalance,
      "/admin/balances": fixtureAdminBalances,
    };
    const json = responses[path];
    await route.fulfill({
      status: json ? 200 : 404,
      json: json || { error: { code: "MISSING", message: "Not connected" } },
    });
  });
  return { reads, writes };
}
const open = (page: Page, url: string) =>
  page.goto(url, { waitUntil: "domcontentloaded" });
const noSidewaysScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("Overview shows my balance in words with one request", async ({
  page,
}) => {
  const { reads } = await serve(page, "member");
  await open(page, "/overview");
  const card = page.getByRole("region", { name: "My balance" });
  await expect(card).toContainText("You have PKR 1,400.00 left");
  expect(reads).toEqual(["/me/balance"]);
});

test("My balance lists each purchase with my share", async ({ page }) => {
  await serve(page, "member");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/balance");
  await expect(page.getByText("Sample shared equipment")).toBeVisible();
  await expect(page.getByText("My share", { exact: true })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("a member cannot open member balances", async ({ page }) => {
  const { reads } = await serve(page, "member");
  await open(page, "/admin/balances");
  await expect(page.getByRole("alert").first()).toContainText(
    "administrator access",
  );
  expect(reads).toEqual([]);
});

test("the super admin searches and exports member balances", async ({
  page,
}) => {
  await serve(page, "admin");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/admin/balances");
  await expect(page.getByText("To pay PKR 100.00").first()).toBeVisible();
  await page.getByLabel("Search members").fill("Sample Member 02");
  await expect(page.getByText("Sample Member 01")).toHaveCount(0);
  await expect(page.getByText("PKR 1,000.00 left")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Export (CSV)" }),
  ).toHaveAttribute("href", "/api/v1/admin/balances/export.csv");
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("an expense shows the share and sends who paid", async ({ page }) => {
  const { writes } = await serve(page, "admin");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/admin/expenses");
  await page.getByLabel("Expense title").fill("Synthetic parts");
  await page.getByLabel("Expense attribution").selectOption("collective");
  await page.getByLabel("Amount (PKR)").fill("2600");
  await page.getByLabel("Description").fill("Synthetic");
  await expect(
    page.getByRole("status", { name: "Share per person" }),
  ).toHaveText("PKR 100.00 each");
  await page.getByRole("button", { name: "Add member" }).click();
  await page
    .getByRole("group", { name: "Who paid?" })
    .getByLabel("Member")
    .selectOption(fixtureData.members[0].id);
  await page.getByLabel("Paid (PKR)").fill("1000");
  await expect(page.getByText("Team fund pays PKR 1,600.00.")).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Record expense" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    split: { kind: "everyone" },
    paid_by: [{ member_id: fixtureData.members[0].id, amount: "1000" }],
  });
});
