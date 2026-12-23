import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  fixtureData,
  fixtureProfile as expiredFixtureProfile,
} from "../../src/dev/fixtures";
const fixtureProfile = {
  ...expiredFixtureProfile,
  session_expires_at: new Date(Date.now() + 3600000).toISOString(),
};
const production = process.env.PORTAL_TEST_PRODUCTION === "1";
const shotsDir = process.env.THEME_SHOTS_DIR;
const themes = ["classic", "dark-green", "ocean", "midnight", "rose"] as const;
const classicBackground = "rgb(244, 246, 245)";

async function serve(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const responses: Record<string, unknown> = {
      "/api/v1/auth/me": { ...fixtureProfile, role: "member" },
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
    const json = responses[p];
    await route.fulfill({
      status: json ? 200 : 403,
      json: json || { error: { code: "FORBIDDEN", message: "Not allowed" } },
    });
  });
}
const htmlTheme = (page: Page) =>
  page.evaluate(() => document.documentElement.getAttribute("data-theme"));
const saved = (page: Page) =>
  page.evaluate(() => localStorage.getItem("portal:theme"));
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
// The Next.js dev badge can cover the sidebar's bottom-left corner, so the
// sidebar button is activated from the keyboard.
async function pressSidebarTheme(page: Page) {
  const button = page.getByRole("button", { name: "Theme", exact: true });
  await expect(button).toBeEnabled();
  await button.focus();
  await page.keyboard.press("Enter");
}
async function openThemeFromAccount(page: Page) {
  await page.getByRole("button", { name: "Change theme" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radiogroup", { name: "Theme" })).toBeVisible();
  return dialog;
}

test.describe("Portal themes", () => {
  test("previewing a theme and cancelling restores the previous one", async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/account", { waitUntil: "domcontentloaded" });
    await expect.poll(() => htmlTheme(page)).toBe("classic");
    const dialog = await openThemeFromAccount(page);
    await dialog.locator("label", { hasText: "Ocean" }).click();
    await expect.poll(() => htmlTheme(page)).toBe("ocean");
    await expect(dialog.getByRole("radio", { name: "Ocean" })).toBeChecked();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => htmlTheme(page)).toBe("classic");
    expect(await saved(page)).toBeNull();

    // Esc and the close button also revert.
    const again = await openThemeFromAccount(page);
    await again.locator("label", { hasText: "Midnight" }).click();
    await expect.poll(() => htmlTheme(page)).toBe("midnight");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => htmlTheme(page)).toBe("classic");
    const third = await openThemeFromAccount(page);
    await third.locator("label", { hasText: "Dark Green" }).click();
    await expect.poll(() => htmlTheme(page)).toBe("dark-green");
    await third.getByRole("button", { name: "Close dialog" }).click();
    await expect.poll(() => htmlTheme(page)).toBe("classic");
    expect(await saved(page)).toBeNull();
  });

  test("the picker works from the keyboard", async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/account", { waitUntil: "domcontentloaded" });
    const dialog = await openThemeFromAccount(page);
    await dialog.getByRole("radio", { name: "Classic Green" }).focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => htmlTheme(page)).toBe("dark-green");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => htmlTheme(page)).toBe("ocean");
    await page.keyboard.press("Escape");
    await expect.poll(() => htmlTheme(page)).toBe("classic");
  });

  test("Apply saves the theme and it survives a reload", async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/account", { waitUntil: "domcontentloaded" });
    const dialog = await openThemeFromAccount(page);
    await dialog.locator("label", { hasText: "Midnight" }).click();
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await saved(page)).toBe("midnight");
    await expect.poll(() => htmlTheme(page)).toBe("midnight");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect.poll(() => htmlTheme(page)).toBe("midnight");
    await expect(page.getByText("Current theme: Midnight.")).toBeVisible();
  });

  test("the sidebar and the mobile menu both open the picker", async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/overview", { waitUntil: "domcontentloaded" });
    await pressSidebarTheme(page);
    await expect(page.getByRole("dialog")).toContainText("Theme");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Theme", exact: true })
      .click();
    await expect(page.getByRole("radiogroup", { name: "Theme" })).toBeVisible();
  });

  test("an unknown saved value falls back to Classic Green", async ({
    page,
  }) => {
    await serve(page);
    await page.addInitScript(() =>
      localStorage.setItem("portal:theme", "neon"),
    );
    await page.goto("/overview", { waitUntil: "domcontentloaded" });
    await expect.poll(() => htmlTheme(page)).toBe("classic");
  });

  test("landing and sign-in pages stay Classic Green", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("portal:theme", "midnight"),
    );
    for (const url of ["/", "/login", "/register", "/forgot-password"]) {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      expect(await htmlTheme(page)).toBeNull();
      expect(
        await page.evaluate(
          () => getComputedStyle(document.body).backgroundColor,
        ),
      ).toBe(classicBackground);
    }
  });

  test("a saved theme shows before React loads", async ({ page }) => {
    test.skip(
      production,
      "Development previews are not available in production.",
    );
    await page.addInitScript(() =>
      localStorage.setItem("portal:theme", "midnight"),
    );
    await page.route("**/_next/static/**/*.js*", (route) => route.abort());
    await page.goto("/dev/preview/overview", { waitUntil: "domcontentloaded" });
    expect(await htmlTheme(page)).toBe("midnight");
  });

  test("the Classic Green swatch keeps its own colours in another theme", async ({
    page,
  }) => {
    await serve(page);
    await page.addInitScript(() =>
      localStorage.setItem("portal:theme", "midnight"),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/account", { waitUntil: "domcontentloaded" });
    await expect.poll(() => htmlTheme(page)).toBe("midnight");
    const dialog = await openThemeFromAccount(page);
    await expect(dialog.locator('[data-theme-preview="classic"]')).toHaveCSS(
      "background-color",
      classicBackground,
    );
  });

  test("leaving the portal removes the theme", async ({ page }) => {
    await serve(page);
    await page.addInitScript(() =>
      localStorage.setItem("portal:theme", "ocean"),
    );
    await page.goto("/overview", { waitUntil: "domcontentloaded" });
    await expect.poll(() => htmlTheme(page)).toBe("ocean");
    await page.getByRole("link", { name: "Team Infinity overview" }).waitFor();
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    expect(await htmlTheme(page)).toBeNull();
  });
});

test.describe("Themes render without overflow", () => {
  test.skip(
    production,
    "Development previews are not available in production.",
  );
  for (const theme of themes) {
    test(`${theme}: key screens and a dialog at 1440 and 390`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(
        (t) => localStorage.setItem("portal:theme", t),
        theme,
      );
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of ["overview", "ledger", "funds", "members"]) {
          await page.goto(`/dev/preview/${route}`, {
            waitUntil: "domcontentloaded",
          });
          await expect(page.locator("main h1")).toBeVisible();
          await expect.poll(() => htmlTheme(page)).toBe(theme);
          expect(await noOverflow(page), `${route} @${width}`).toBe(true);
          if (shotsDir && route === "overview") {
            mkdirSync(shotsDir, { recursive: true });
            await page.screenshot({
              path: path.join(shotsDir, `overview-${theme}-${width}.png`),
            });
          }
        }
        await page.goto("/dev/preview/overview", {
          waitUntil: "domcontentloaded",
        });
        if (width < 1024) {
          await page.getByRole("button", { name: "Open navigation" }).click();
          await page
            .getByRole("dialog")
            .getByRole("button", { name: "Theme", exact: true })
            .click();
        } else {
          await pressSidebarTheme(page);
        }
        const dialog = page.getByRole("dialog");
        await expect(dialog.getByRole("radio", { name: /./ })).toHaveCount(5);
        await expect(
          dialog.getByRole("button", { name: "Apply" }),
        ).toBeVisible();
        expect(await noOverflow(page), `dialog @${width}`).toBe(true);
        const box = await dialog.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        if (shotsDir)
          await page.screenshot({
            path: path.join(shotsDir, `dialog-${theme}-${width}.png`),
          });
      }
      expect(errors).toEqual([]);
    });
  }
});
