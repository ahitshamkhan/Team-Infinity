import { test, expect, type Page } from "@playwright/test";
import {
  fixtureData,
  fixtureProfile as expiredFixtureProfile,
} from "../../src/dev/fixtures";
const fixtureProfile = {
  ...expiredFixtureProfile,
  session_expires_at: new Date(Date.now() + 3600000).toISOString(),
};
async function serve(page: Page, role: "admin" | "member") {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const responses: Record<string, unknown> = {
      "/api/v1/auth/me": { ...fixtureProfile, role },
      "/api/v1/finance/summary": fixtureData.summary,
      "/api/v1/members": {
        items: fixtureData.members,
        total: 26,
        page: 1,
        page_size: 100,
      },
      "/api/v1/groups": fixtureData.groups,
      "/api/v1/transactions": fixtureData.transactions,
    };
    const json = responses[path];
    await route.fulfill({
      status: json ? 200 : 403,
      json: json || { error: { code: "FORBIDDEN", message: "Not allowed" } },
    });
  });
}
test("the mobile menu has one visible Sign out button", async ({ page }) => {
  await serve(page, "member");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/overview", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Open navigation" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Sign out" })).toHaveCount(1);
  await expect(
    dialog.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible();
});
test("the account page has both sign-out buttons", async ({ page }) => {
  await serve(page, "member");
  await page.goto("/account", { waitUntil: "domcontentloaded" });
  const main = page.locator("main");
  await expect(
    main.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole("button", { name: "Sign out of all sessions" }),
  ).toBeVisible();
});
test("the view switch hides and restores the admin menu", async ({ page }) => {
  await serve(page, "admin");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  const approvals = page.getByRole("link", { name: "Approvals", exact: true });
  await expect(approvals).toBeVisible();
  await page.getByRole("button", { name: "View as member" }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(approvals).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add expense" })).toHaveCount(0);
  await expect(
    page.getByText("Viewing as member").locator("visible=true"),
  ).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(
    page.getByText("Viewing as member").locator("visible=true"),
  ).toBeVisible();
  await page.getByRole("button", { name: "View as admin" }).click();
  await expect(approvals).toBeVisible();
  await expect(
    page.getByText("Viewing as member").locator("visible=true"),
  ).toHaveCount(0);
});
test("a member does not see the view switch", async ({ page }) => {
  await serve(page, "member");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/overview", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("link", { name: "Overview", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "View as admin" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "View as member" }),
  ).toHaveCount(0);
});
