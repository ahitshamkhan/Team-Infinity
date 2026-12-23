import { test, expect, type Page } from "@playwright/test";
import {
  fixtureApprovals,
  fixtureData,
  fixtureGroupRecords,
  fixtureProfile as expiredFixtureProfile,
} from "../../src/dev/fixtures";
const fixtureProfile = {
  ...expiredFixtureProfile,
  session_expires_at: new Date(Date.now() + 3600000).toISOString(),
};
const who = {
  super: { role: "admin", admin_role: "super" },
  group: { role: "member", admin_role: "group" },
  member: { role: "member", admin_role: null },
} as const;
const groupId = fixtureGroupRecords.group_id;
/** A member sees the same records with nothing to do to them. */
const readOnly = {
  ...fixtureGroupRecords,
  can_add: false,
  records: fixtureGroupRecords.records.map((r) => ({
    ...r,
    can_edit: false,
    can_cancel: false,
    can_request_change: false,
  })),
};

/** Synthetic API. Returns the private reads and every write the page makes. */
async function serve(
  page: Page,
  as: keyof typeof who,
  { records = fixtureGroupRecords, hidden = false } = {},
) {
  const reads: string[] = [];
  const writes: {
    path: string;
    body: Record<string, unknown>;
    key: string | undefined;
  }[] = [];
  const groups = fixtureData.groups.map((g) =>
    hidden ? { ...g, contribution: null, expenditure: null } : g,
  );
  const pageOf = <T>(items: T[]) => ({
    items,
    total: items.length,
    page: 1,
    page_size: 25,
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    if (request.method() !== "GET") {
      writes.push({
        path,
        body: request.postDataJSON(),
        key: request.headers()["idempotency-key"],
      });
      return route.fulfill({
        status: path.endsWith("/records") ? 201 : 200,
        json: fixtureApprovals[0],
      });
    }
    if (path.endsWith("/records") || url.searchParams.has("group_id"))
      reads.push(path);
    const responses: Record<string, unknown> = {
      "/auth/me": { ...fixtureProfile, ...who[as] },
      "/auth/csrf": { csrf_token: "synthetic-csrf" },
      "/finance/summary": fixtureData.summary,
      "/members": pageOf(fixtureData.members),
      "/groups": groups,
      [`/groups/${groupId}`]: {
        ...groups[0],
        members: records.members,
      },
      [`/groups/${groupId}/records`]: records,
      "/transactions": fixtureData.transactions,
      "/group-approvals": pageOf(
        url.searchParams.get("view") === "history" ? [] : fixtureApprovals,
      ),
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
const narrow = (page: Page) =>
  page.setViewportSize({ width: 390, height: 844 });
const noSidewaysScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("a member reads their group's money but cannot change it", async ({
  page,
}) => {
  await serve(page, "member", { records: readOnly });
  await narrow(page);
  await open(page, `/groups/${groupId}`);
  await expect(page.getByText("Sample group purchase")).toBeVisible();
  await expect(page.getByText("PKR 900.00 left")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("a private group shows no money and asks for none", async ({ page }) => {
  const { reads } = await serve(page, "member", { hidden: true });
  await open(page, `/groups/${groupId}`);
  await expect(page.getByText("Private").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Group money" })).toHaveCount(
    0,
  );
  expect(reads).toEqual([]);
});

test("the team lead adds a purchase for approval", async ({ page }) => {
  const { writes } = await serve(page, "member");
  await narrow(page);
  await open(page, `/groups/${groupId}`);
  await page.getByRole("button", { name: "Add purchase" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Synthetic parts");
  await dialog.getByLabel("Amount (PKR)").fill("300");
  const count = fixtureGroupRecords.members.length;
  await expect(
    dialog.getByRole("status", { name: "Share per person" }),
  ).toHaveText(`PKR ${(300 / count).toFixed(2)} each`);
  expect(await noSidewaysScroll(page)).toBe(true);
  await dialog.getByRole("button", { name: "Send for approval" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].key).toBeTruthy();
  expect(writes[0].body).toMatchObject({
    kind: "purchase",
    amount: "300",
    paid_by: [],
    split: { kind: "everyone" },
  });
});

test("a group admin must give a reason to reject", async ({ page }) => {
  const { writes } = await serve(page, "group");
  await narrow(page);
  await open(page, "/group-approvals");
  await page.getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Reject" });
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText("five characters");
  expect(writes).toHaveLength(0);
  await dialog.getByLabel("Reason").fill("Receipt is missing");
  await confirm.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({
    expected_version: 1,
    decision: "reject",
    note: "Receipt is missing",
  });
});

test("approvals have a history tab and are closed to members", async ({
  page,
}) => {
  await serve(page, "super");
  await open(page, "/group-approvals");
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByText("No history yet")).toBeVisible();
  await serve(page, "member");
  await open(page, "/group-approvals");
  await expect(page.getByRole("alert").first()).toContainText("group admins");
});

test("failed group records keep the rest of the group page", async ({
  page,
}) => {
  await serve(page, "super");
  await page.route(`**/api/v1/groups/${groupId}/records`, (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "FAILED", message: "Synthetic failure" } },
    }),
  );
  await open(page, `/groups/${groupId}`);
  const main = page.locator("main");
  await expect(main.getByRole("alert")).toContainText(
    "Group money and records could not be loaded.",
  );
  await expect(
    page.getByRole("heading", { name: fixtureData.groups[0].name }),
  ).toBeVisible();
  const members = main.locator("section").filter({
    has: page.getByRole("heading", { name: "Current group members" }),
  });
  await expect(members.getByText(fixtureData.members[0].name)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Transaction history" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Historical group", { exact: true }),
  ).toHaveValue(groupId);
  await expect(
    main.getByText(fixtureData.transactions.items[0].title!).first(),
  ).toBeVisible();
});

test("the overview does not wait for groups to ask for transactions", async ({
  page,
}) => {
  await serve(page, "member");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/groups", async (route) => {
    await held;
    await route.fallback();
  });
  const transactions = page.waitForRequest((request) =>
    new URL(request.url()).pathname.endsWith("/api/v1/transactions"),
  );
  await open(page, "/overview");
  await transactions;
  release();
});
