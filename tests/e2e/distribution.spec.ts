import { test, expect, type Page } from "@playwright/test";
import { LoginPage } from "./pages/LoginPage";

// Precondition: the seeded database. Bar is seeded in OPEN_FOR_PREFERENCES, and a preview needs ASSIGNING,
// so the test moves Bar there and puts it back afterwards.
// WARNING: the test COMMITS assignments to the database. Reseed the dev database before any rerun
// (npx prisma migrate reset --force), otherwise a second run finds no proposed cells.

type TradeRow = { id: string; name: string; status: string };

const STATUS_ORDER = ["PLANNING", "OPEN_FOR_PREFERENCES", "ASSIGNING", "FINALIZED", "COMPLETED"];

async function listTrades(page: Page): Promise<TradeRow[]> {
  const res = await page.request.get("/api/environments");
  expect(res.ok()).toBe(true);
  return (await res.json()).data as TradeRow[];
}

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

function headerSwitcher(page: Page) {
  return page.locator("header").getByRole("button", { name: /Select a trade|›/ });
}

/** Sum of the "N of ..." values in the analysis table's Assigned column. */
async function analysisAssignedTotal(page: Page): Promise<number> {
  const cells = await page.locator("table").filter({ hasText: "Violations" }).locator("tbody tr td:nth-child(2)").allTextContents();
  return cells.reduce((sum, text) => sum + Number.parseInt(text, 10), 0);
}

test.describe("Distribution preview, PDF and commit", () => {
  test("preview, export PDF, discard, preview again and commit", async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(process.env.ADMIN_PASSWORD || "test-password");

    const bar = (await listTrades(page)).find((trade) => trade.name === "Bar");
    expect(bar, "seeded trade Bar").toBeTruthy();
    if (!bar) return;

    // Set only once Bar is in ASSIGNING, so a failed setup leaves the status alone and reports its own error
    let moved = false;
    try {
      // A run that was interrupted can leave Bar in another status; bring it to ASSIGNING from wherever it is
      await moveTradeTo(page, bar, bar.status, "ASSIGNING");
      moved = true;

      // Team, Availability Heatmap, for Bar
      await page.goto("/admin/team");
      await headerSwitcher(page).click();
      await page.locator("header").getByRole("button", { name: /^[●○] Bar/ }).click();
      await expect(headerSwitcher(page)).toContainText("› Bar");
      await page.getByRole("button", { name: "Availability Heatmap" }).click();
      await expect(page.getByRole("button", { name: "Export PDF" })).toBeVisible();

      // Preview all: proposed cells appear, with the summary bar
      await page.getByRole("button", { name: "Preview all" }).click();
      const proposed = page.locator('[data-state="proposed"]');
      await expect(proposed.first(), "preview proposes cells; a previous run's commit needs a DB reset").toBeVisible();
      await expect(page.getByTestId("preview-summary-bar")).toContainText(/filled \d+\/\d+/);

      // Export PDF during a preview downloads a Preview file
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export PDF" }).click(),
      ]);
      expect(download.suggestedFilename()).toContain("Preview");

      // Discard: no proposed cell remains, and the preview toolbar is gone
      await page.getByRole("button", { name: "Discard" }).click();
      await expect(proposed).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Preview all" })).toBeVisible();

      // Preview again, then commit. After the commit the preview cells are assigned: kept ones stay, proposed ones are written
      await page.getByRole("button", { name: "Preview all" }).click();
      await expect(proposed.first()).toBeVisible();
      const assigned = page.locator('[data-state="assigned"]');
      const expectedAssigned = (await proposed.count()) + (await page.locator('[data-state="kept"]').count());

      await page.getByRole("button", { name: "Commit preview" }).click();
      await expect(page.getByRole("button", { name: "Preview all" })).toBeVisible();
      await expect(proposed).toHaveCount(0);
      await expect(assigned).toHaveCount(expectedAssigned);

      // The analysis table reloaded: its assigned total matches the committed cells
      await expect.poll(() => analysisAssignedTotal(page)).toBe(expectedAssigned);
    } finally {
      if (moved) {
        // Restore the seeded status; committed assignments belong to the dev database and are reset with it
        const restore = await page.request.post(`/api/environments/${bar.id}/transition`, {
          data: { targetStatus: "OPEN_FOR_PREFERENCES" },
        });
        expect(restore.ok(), "restore Bar to OPEN_FOR_PREFERENCES").toBeTruthy();
      }
    }
  });
});
