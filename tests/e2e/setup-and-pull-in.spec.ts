import { test, expect, type Page } from "@playwright/test";
import { LoginPage } from "./pages/LoginPage";

// Seeded by prisma/seed.ts. The festival's dates are 2026-06-20 to 2026-06-24 for the festival and every trade.
const FESTIVAL_NAME = "Starlight Meadow Festival 2026";
const FESTIVAL_START = "2026-06-20";
const FESTIVAL_END = "2026-06-24";
const FESTIVAL_ADMIN_PASSWORD = "starlight-admin-2026";
const BAR_ADMIN_PASSWORD = "bar-admin-2026";
const GATE_ADMIN_PASSWORD = "gate-admin-2026";

type TradeRow = { id: string; name: string; status: string };

/** Ends any current session, then signs in with the password. */
async function signInAs(page: Page, password: string) {
  await page.context().clearCookies();
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await page.evaluate(() => localStorage.clear());
  await loginPage.login(password);
}

/** The trades the current session can see. */
async function listTrades(page: Page): Promise<TradeRow[]> {
  const res = await page.request.get("/api/environments");
  expect(res.ok()).toBe(true);
  return (await res.json()).data as TradeRow[];
}

// Trade statuses in workflow order; a transition moves one step in either direction.
const STATUS_ORDER = ["PLANNING", "OPEN_FOR_PREFERENCES", "ASSIGNING", "FINALIZED", "COMPLETED"];

/** Moves a trade to the target status one step at a time, asserting that every step succeeds. */
async function moveTradeTo(page: Page, trade: TradeRow, from: string, target: string) {
  let index = STATUS_ORDER.indexOf(from);
  const goal = STATUS_ORDER.indexOf(target);
  while (index !== goal) {
    index += index < goal ? 1 : -1;
    const res = await page.request.post(`/api/environments/${trade.id}/transition`, {
      data: { targetStatus: STATUS_ORDER[index] },
    });
    expect(res.ok(), `${trade.name} transition to ${STATUS_ORDER[index]}`).toBeTruthy();
  }
}

/** The header's trade switcher button. */
function headerSwitcher(page: Page) {
  return page.locator("header").getByRole("button", { name: /Select a trade|›/ });
}

async function openFestivalSetup(page: Page) {
  await page.goto("/admin/setup");
  await page.getByLabel("Festival", { exact: true }).selectOption({ label: FESTIVAL_NAME });
}

test.describe("Trade setup and pool pull-in", () => {
  test("a festival admin creates a trade and its dates are the festival's", async ({ page }) => {
    const tradeName = `E2E Trade ${Date.now().toString(36)}`;
    await signInAs(page, FESTIVAL_ADMIN_PASSWORD);
    await openFestivalSetup(page);

    try {
      await page.getByRole("button", { name: "+ New trade" }).click();
      await expect(page.getByLabel("Start Date")).toHaveValue(FESTIVAL_START);
      await expect(page.getByLabel("End Date")).toHaveValue(FESTIVAL_END);

      await page.getByLabel("Trade Name").fill(tradeName);
      await page.getByRole("button", { name: "Create Trade" }).click();

      // The new trade appears in the list and opens in the editor with the festival's dates
      await expect(page.getByRole("listitem").filter({ hasText: tradeName })).toBeVisible();
      await expect(page.getByRole("button", { name: "Update Trade" })).toBeVisible();
      await expect(page.getByLabel("Start Date")).toHaveValue(FESTIVAL_START);
      await expect(page.getByLabel("End Date")).toHaveValue(FESTIVAL_END);
    } finally {
      // Remove the trade again so a rerun starts from the seeded state, also after a failed assertion
      const created = (await listTrades(page)).find((trade) => trade.name === tradeName);
      if (created) {
        const res = await page.request.delete(`/api/environments/${created.id}`);
        expect(res.ok(), "delete the trade this run created").toBeTruthy();
      }
    }
  });

  test("selecting a trade in setup selects it in the header, and back", async ({ page }) => {
    await signInAs(page, FESTIVAL_ADMIN_PASSWORD);
    await openFestivalSetup(page);

    // Setup to header
    await page.getByRole("listitem").filter({ hasText: "Gate" }).getByRole("button").click();
    await expect(headerSwitcher(page)).toContainText("› Gate");

    // Header to setup
    await headerSwitcher(page).click();
    await page.locator("header").getByRole("button", { name: /Stage/ }).click();
    await expect(headerSwitcher(page)).toContainText("› Stage");
    await expect(
      page.getByRole("listitem").filter({ hasText: "Stage" }).getByRole("button"),
    ).toHaveAttribute("aria-current", "true");
    await expect(
      page.getByRole("listitem").filter({ hasText: "Gate" }).getByRole("button"),
    ).not.toHaveAttribute("aria-current", "true");
  });

  test("a trade admin books a member who is registered only in another trade", async ({ page }) => {
    const alias = `GateOnly${Date.now().toString(36)}`;

    // A profile that exists only in Gate: Gate's admin creates it there
    await signInAs(page, GATE_ADMIN_PASSWORD);
    const [gate] = await listTrades(page);
    const created = await page.request.post("/api/members", {
      data: { alias, avatarId: "🦊", capabilities: ["TEAM_MEMBER"], environmentId: gate.id },
    });
    expect(created.status()).toBe(201);

    // Bar's admin; manual booking needs the Assigning state
    await signInAs(page, BAR_ADMIN_PASSWORD);
    const [bar] = await listTrades(page);
    expect(bar.name).toBe("Bar");
    // A run that was interrupted can leave Bar in another status; bring it back to the seeded one first
    if (bar.status !== "OPEN_FOR_PREFERENCES") {
      await moveTradeTo(page, bar, bar.status, "OPEN_FOR_PREFERENCES");
    }
    await moveTradeTo(page, bar, "OPEN_FOR_PREFERENCES", "ASSIGNING");

    try {
      await page.goto("/admin/shifts/schedule");
      await headerSwitcher(page).click();
      await page.locator("header").getByRole("button", { name: /Bar/ }).click();
      await expect(headerSwitcher(page)).toContainText("› Bar");

      // Open a Bar shift and search the pool by alias
      await page.getByRole("button", { name: "Edit shift" }).first().click();
      await page.getByLabel("Find someone by alias").fill(alias);
      await page.getByRole("button", { name: alias, exact: true }).click();
      await expect(page.getByText(`${alias} added to Bar`)).toBeVisible();

      // The member is now on Bar's team list
      await page.goto("/admin/team");
      await page.getByRole("button", { name: "Trade Members" }).click();
      await expect(page.getByText(alias, { exact: true })).toBeVisible();
    } finally {
      // This run moved Bar to ASSIGNING, so put it back to the seeded state
      const restore = await page.request.post(`/api/environments/${bar.id}/transition`, {
        data: { targetStatus: "OPEN_FOR_PREFERENCES" },
      });
      expect(restore.ok(), "restore Bar to OPEN_FOR_PREFERENCES").toBeTruthy();
    }
  });
});
