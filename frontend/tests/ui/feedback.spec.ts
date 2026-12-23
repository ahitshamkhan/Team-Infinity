import { test, expect, type Page } from "@playwright/test";
import {
  fixtureData,
  fixtureFeedbackInbox,
  fixtureMyFeedback,
  fixtureProfile as expiredFixtureProfile,
} from "../../src/dev/fixtures";
const fixtureProfile = {
  ...expiredFixtureProfile,
  session_expires_at: new Date(Date.now() + 3600000).toISOString(),
};
const production = process.env.PORTAL_TEST_PRODUCTION === "1";
const themes = ["classic", "dark-green", "ocean", "midnight", "rose"] as const;
type Sent = { path: string; body: Record<string, unknown> };

/** Synthetic API. Returns every feedback request the page makes. */
async function serve(
  page: Page,
  role: "admin" | "member",
  mine = fixtureMyFeedback,
) {
  const reads: string[] = [];
  const writes: Sent[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1", "");
    const pageOf = <T>(items: T[]) => {
      const n = Number(url.searchParams.get("page") ?? 1);
      return {
        items: items.slice((n - 1) * 25, n * 25),
        total: items.length,
        page: n,
        page_size: 25,
      };
    };
    if (path.includes("feedback")) {
      if (route.request().method() === "POST") {
        writes.push({ path, body: route.request().postDataJSON() });
        return route.fulfill({
          status: 200,
          json: path.startsWith("/admin")
            ? fixtureFeedbackInbox[0]
            : fixtureMyFeedback[1],
        });
      }
      reads.push(path + url.search);
      return route.fulfill({
        json: path.startsWith("/admin")
          ? pageOf(
              fixtureFeedbackInbox.filter(
                (f) => f.status === url.searchParams.get("status"),
              ),
            )
          : pageOf(mine),
      });
    }
    const responses: Record<string, unknown> = {
      "/auth/me": { ...fixtureProfile, role },
      "/auth/csrf": { csrf_token: "synthetic-csrf" },
      "/finance/summary": fixtureData.summary,
      "/members": pageOf(fixtureData.members),
      "/groups": fixtureData.groups,
      "/transactions": fixtureData.transactions,
    };
    const json = responses[path];
    await route.fulfill({
      status: json ? 200 : 404,
      json: json || { error: { code: "MISSING", message: "Not connected" } },
    });
  });
  return { reads, writes };
}
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.describe("Feedback for members", () => {
  test("the form validates, counts characters and sends", async ({ page }) => {
    const { reads, writes } = await serve(page, "member");
    await page.goto("/feedback", { waitUntil: "domcontentloaded" });
    const submit = page.getByRole("button", { name: "Send feedback" });
    await submit.click();
    await expect(page.locator("main form").getByRole("alert")).toHaveText([
      "Choose a category.",
      "Write at least 5 characters.",
    ]);
    const message = page.getByLabel("Message", { exact: true });
    await message.fill("   abc   ");
    await page.getByLabel("Category", { exact: true }).selectOption("problem");
    await submit.click();
    await expect(page.locator("main form").getByRole("alert")).toHaveText([
      "Write at least 5 characters.",
    ]);
    expect(writes).toHaveLength(0);
    await expect(message).toHaveAttribute("maxlength", "1000");
    await message.fill("A synthetic problem");
    await expect(page.getByText("19 / 1000 characters")).toBeVisible();
    const before = reads.length;
    await submit.click();
    await expect(page.getByText("Feedback sent.")).toBeVisible();
    expect(writes).toEqual([
      {
        path: "/me/feedback",
        body: { category: "problem", message: "A synthetic problem" },
      },
    ]);
    await expect(message).toHaveValue("");
    // The list is read again after the write.
    await expect.poll(() => reads.length).toBeGreaterThan(before);
  });

  test("the list shows date, category, status and reply", async ({ page }) => {
    await serve(page, "member");
    await page.goto("/feedback", { waitUntil: "domcontentloaded" });
    const rows = page
      .getByRole("list", { name: "Your feedback" })
      .getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Suggestion");
    await expect(rows.first()).toContainText("13 Dec 2026");
    await expect(rows.first()).toContainText("Done");
    await expect(rows.first()).toContainText(
      "Good idea. It is planned for January.",
    );
    await expect(rows.nth(1)).toContainText("New");
  });

  test("empty and error states are shown", async ({ page }) => {
    await serve(page, "member", []);
    await page.goto("/feedback", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("No feedback yet")).toBeVisible();
    await page.route("**/api/v1/me/feedback?*", (r) =>
      r.fulfill({ status: 500, json: { error: { message: "Synthetic" } } }),
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByText("Your feedback could not be loaded. Please try again."),
    ).toBeVisible();
    // The form still works when only the list fails.
    await expect(
      page.getByRole("button", { name: "Send feedback" }),
    ).toBeEnabled();
  });

  test("a member cannot open the inbox", async ({ page }) => {
    const { reads } = await serve(page, "member");
    await page.goto("/admin/feedback", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByText("You do not have administrator access to this page."),
    ).toBeVisible();
    expect(reads).toEqual([]);
    await page.goto("/feedback", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("link", { name: "Feedback", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Feedback inbox" }),
    ).toHaveCount(0);
  });

  test("other pages do not request feedback", async ({ page }) => {
    const { reads } = await serve(page, "admin");
    for (const url of ["/overview", "/notifications", "/admin/extensions"]) {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle");
    }
    expect(reads).toEqual([]);
  });
});

test.describe("Feedback inbox", () => {
  test("an administrator can change the status and reply", async ({ page }) => {
    const { writes } = await serve(page, "admin");
    await page.goto("/admin/feedback", { waitUntil: "domcontentloaded" });
    const item = fixtureFeedbackInbox[0];
    const rows = page
      .getByRole("list", { name: "Feedback", exact: true })
      .getByRole("listitem");
    await expect(rows).toHaveCount(25);
    // Markup in a message is shown as text, never as HTML.
    await expect(rows.first()).toContainText("<b>Plain text only</b>");
    await expect(rows.first().locator("b")).toHaveCount(0);
    await rows
      .first()
      .getByRole("button", { name: `Reply to feedback from ${item.user_name}` })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Status", { exact: true }).selectOption("done");
    await dialog.getByLabel("Reply (optional)").fill("  Thank you.  ");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Feedback updated.")).toBeVisible();
    expect(writes).toEqual([
      {
        path: `/admin/feedback/${item.id}/update`,
        body: {
          status: "done",
          reply: "Thank you.",
          expected_version: item.version,
        },
      },
    ]);
  });

  test("a conflict stays visible in the dialog", async ({ page }) => {
    await serve(page, "admin");
    await page.route("**/api/v1/admin/feedback/*/update", (r) =>
      r.fulfill({
        status: 409,
        json: {
          error: {
            code: "STALE_VERSION",
            message: "Feedback changed. Please reload.",
          },
        },
      }),
    );
    await page.goto("/admin/feedback", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: /^Reply to feedback from/ })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reply (optional)").fill("Kept text");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "Feedback changed. Please reload.",
    );
    await expect(dialog.getByLabel("Reply (optional)")).toHaveValue(
      "Kept text",
    );
  });

  test("tabs and pages load their own rows", async ({ page }) => {
    await serve(page, "admin");
    await page.goto("/admin/feedback", { waitUntil: "domcontentloaded" });
    const rows = page
      .getByRole("list", { name: "Feedback", exact: true })
      .getByRole("listitem");
    await expect(page.getByText("1–25 of 27 entries")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("26–27 of 27 entries")).toBeVisible();
    await expect(rows).toHaveCount(2);
    await page.getByRole("tab", { name: "Done" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Administrator reply");
    await page.getByRole("tab", { name: "Reviewing" }).click();
    await expect(rows.first()).toContainText("Problem");
  });
});

test.describe("Feedback layout", () => {
  test.skip(
    production,
    "Development previews are not available in production.",
  );
  for (const theme of themes) {
    test(`${theme}: no overflow at 1440 and 390`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(
        (t) => localStorage.setItem("portal:theme", t),
        theme,
      );
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/dev/preview/feedback", {
          waitUntil: "domcontentloaded",
        });
        await expect(
          page.getByRole("heading", { name: "Your feedback" }),
        ).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        expect(await noOverflow(page), `feedback @${width}`).toBe(true);
        await page.goto("/dev/preview/admin/feedback", {
          waitUntil: "domcontentloaded",
        });
        await page
          .getByRole("button", { name: /^Reply to feedback from/ })
          .first()
          .click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        expect(await noOverflow(page), `inbox @${width}`).toBe(true);
        const box = await dialog.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
      expect(errors).toEqual([]);
    });
  }
});
