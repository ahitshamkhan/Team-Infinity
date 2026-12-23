import { test, expect, type Page } from "@playwright/test";
import {
  fixtureData,
  fixtureManagedGroups,
  fixtureMyFeedback,
  fixtureProfile as expiredFixtureProfile,
  fixtureRoles,
} from "../../src/dev/fixtures";
const fixtureProfile = {
  ...expiredFixtureProfile,
  session_expires_at: new Date(Date.now() + 3600000).toISOString(),
};
const production = process.env.PORTAL_TEST_PRODUCTION === "1";
const themes = ["classic", "dark-green", "ocean", "midnight", "rose"] as const;
const who = {
  super: { role: "admin", admin_role: "super" },
  group: { role: "member", admin_role: "group" },
  member: { role: "member", admin_role: null },
} as const;

/** Synthetic API. Returns the role reads and every write the page makes. */
async function serve(
  page: Page,
  as: keyof typeof who,
  groups = fixtureData.groups,
) {
  const reads: string[] = [];
  const writes: { path: string; body: unknown }[] = [];
  let mine = fixtureMyFeedback;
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
      const hidden = /^\/me\/feedback\/([^/]+)\/hide$/.exec(path);
      if (hidden) {
        mine = mine.filter((f) => f.id !== hidden[1]);
        return route.fulfill({ json: { id: hidden[1], hidden: true } });
      }
      return route.fulfill({ json: fixtureRoles });
    }
    if (path === "/admin/roles" || path === "/group-admin/groups")
      reads.push(path);
    const responses: Record<string, unknown> = {
      "/auth/me": { ...fixtureProfile, ...who[as] },
      "/auth/csrf": { csrf_token: "synthetic-csrf" },
      "/finance/summary": fixtureData.summary,
      "/members": pageOf(fixtureData.members),
      "/groups": groups,
      "/transactions": fixtureData.transactions,
      "/admin/roles": fixtureRoles,
      "/group-admin/groups": fixtureManagedGroups.slice(0, 5),
      "/me/feedback": pageOf(mine),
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
const sidebar = (page: Page) => page.getByRole("complementary");

test.describe("Roles page", () => {
  test("a group admin is changed only after confirming", async ({ page }) => {
    const { writes } = await serve(page, "super");
    await open(page, "/admin/roles");
    const card = page.getByRole("region", { name: "Groups 1-5 admin" });
    await expect(card).toContainText(fixtureRoles.group_admins[0].holder!.name);
    await expect(
      page.getByRole("region", { name: "Groups 6-10 admin" }),
    ).toContainText("Not set");
    const save = card.getByRole("button", {
      name: "Save Member for Groups 1-5",
    });
    await expect(save).toBeDisabled();
    const next = fixtureData.members[4];
    await card
      .getByLabel("Member for Groups 1-5")
      .first()
      .selectOption(next.id);
    await save.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(
      "They must sign in again with an email code.",
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(writes).toHaveLength(0);
    await save.click();
    await dialog.getByRole("button", { name: "Make group admin" }).click();
    await expect(page.getByText("Group admin updated.")).toBeVisible();
    expect(writes).toEqual([
      {
        path: "/admin/roles/group-admins/2",
        body: {
          member_id: next.id,
          expected_member_id: fixtureRoles.group_admins[0].holder!.id,
        },
      },
    ]);
  });

  test("a team lead can be removed", async ({ page }) => {
    const { writes } = await serve(page, "super");
    await open(page, "/admin/roles");
    const rows = page
      .getByRole("list", { name: "Team leads" })
      .getByRole("listitem");
    await expect(rows).toHaveCount(10);
    const group = fixtureRoles.groups[0];
    await rows.first().getByRole("combobox").selectOption("");
    await rows.first().getByRole("button", { name: /^Save/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Remove role" })
      .click();
    await expect(page.getByText("Team lead updated.")).toBeVisible();
    expect(writes).toEqual([
      {
        path: `/admin/roles/team-leads/${group.id}`,
        body: { member_id: null, expected_version: group.version },
      },
    ]);
  });

  test("a refused change stays visible in the dialog", async ({ page }) => {
    await serve(page, "super");
    await page.route("**/api/v1/admin/roles/group-admins/*", (r) =>
      r.fulfill({
        status: 409,
        json: {
          error: {
            code: "STALE_VERSION",
            message: "This role changed. Please reload.",
          },
        },
      }),
    );
    await open(page, "/admin/roles");
    const card = page.getByRole("region", { name: "Groups 1-5 admin" });
    await card.getByRole("combobox").selectOption("");
    await card.getByRole("button", { name: /^Save/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Remove role" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "This role changed. Please reload.",
    );
  });

  test("roles are loaded only on their own screens", async ({ page }) => {
    const { reads } = await serve(page, "super");
    for (const url of ["/overview", "/groups", "/admin/members"]) {
      await open(page, url);
      await page.waitForLoadState("networkidle");
    }
    expect(reads).toEqual([]);
  });
});

test.describe("Group admin", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test("sees their groups, and member view hides the menu", async ({
    page,
  }) => {
    await serve(page, "group");
    await open(page, "/managed-groups");
    await expect(sidebar(page).getByText("Group admin")).toHaveCount(2);
    for (const g of fixtureManagedGroups.slice(0, 5))
      await expect(
        page.getByRole("list", { name: `Members of ${g.name}` }),
      ).toBeVisible();
    await expect(page.getByRole("list", { name: /^Members of/ })).toHaveCount(
      5,
    );
    const menu = page.getByRole("link", { name: "Groups I manage" });
    await expect(menu).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Administration" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "View as member" }).click();
    await expect(page).toHaveURL(/\/overview$/);
    await expect(menu).toHaveCount(0);
    await page.getByRole("button", { name: "View as admin" }).click();
    await expect(menu).toBeVisible();
  });
  test("cannot open the super admin pages", async ({ page }) => {
    const { reads } = await serve(page, "group");
    await open(page, "/admin/roles");
    await expect(
      page.getByText("You do not have administrator access to this page."),
    ).toBeVisible();
    expect(reads).toEqual([]);
  });
  test("a member cannot open Groups I manage", async ({ page }) => {
    const { reads } = await serve(page, "member");
    await open(page, "/managed-groups");
    await expect(
      page.getByText("Only group admins can open this page."),
    ).toBeVisible();
    expect(reads).toEqual([]);
  });
});

test.describe("Role labels", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const led = fixtureData.groups.map((g, i) =>
    i === 0
      ? { ...g, team_lead: { id: fixtureProfile.member_id!, name: "Lead" } }
      : g,
  );
  for (const [as, groups, label] of [
    ["super", fixtureData.groups, "Super admin"],
    ["group", fixtureData.groups, "Group admin"],
    ["member", led, "Team lead"],
    ["member", fixtureData.groups, "Member"],
  ] as const)
    test(`the user card says ${label}`, async ({ page }) => {
      await serve(page, as, groups);
      await open(page, "/overview");
      await expect(
        sidebar(page).getByText(label, { exact: true }),
      ).toBeVisible();
    });
  test("everyone sees the team lead of a group", async ({ page }) => {
    await serve(page, "member");
    await open(page, "/groups");
    const lead = `Team lead: ${fixtureData.groups[0].team_lead!.name}`;
    await expect(page.getByText(lead)).toBeVisible();
    await expect(page.getByText("Team lead: Not set")).toHaveCount(1);
  });
});

test("a member can delete feedback from their own list", async ({ page }) => {
  const { writes } = await serve(page, "member");
  await open(page, "/feedback");
  const rows = page
    .getByRole("list", { name: "Your feedback" })
    .getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await rows
    .first()
    .getByRole("button", { name: /^Delete feedback/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "This removes it from your list. The super admin keeps a record.",
  );
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows).toHaveCount(1);
  expect(writes).toEqual([
    { path: `/me/feedback/${fixtureMyFeedback[0].id}/hide`, body: {} },
  ]);
});

test.describe("Roles layout", () => {
  test.skip(
    production,
    "Development previews are not available in production.",
  );
  test("the inbox marks feedback its sender deleted", async ({ page }) => {
    await open(page, "/dev/preview/admin/feedback");
    await expect(page.getByText("Deleted by sender")).toHaveCount(1);
  });
  for (const theme of themes)
    test(`${theme}: no overflow at 1440 and 390`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(
        (t) => localStorage.setItem("portal:theme", t),
        theme,
      );
      const fits = () =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const url of [
          "groups",
          `groups/${fixtureData.groups[0].id}`,
          "managed-groups?audience=group",
          "feedback",
          "admin/roles",
        ]) {
          await open(page, `/dev/preview/${url}`);
          await expect(page.locator("main h1")).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          expect(await fits(), `${url} @${width}`).toBe(true);
        }
        const card = page.getByRole("region", { name: "Groups 1-5 admin" });
        await card.getByRole("combobox").selectOption("");
        await card.getByRole("button", { name: /^Save/ }).click();
        const box = await page.getByRole("dialog").boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        expect(await fits(), `dialog @${width}`).toBe(true);
      }
      expect(errors).toEqual([]);
    });
});
