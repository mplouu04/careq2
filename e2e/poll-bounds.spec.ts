import { test, expect } from "@playwright/test";
import { localDisplayFixtures, pairFixture } from "./display-fixtures";

test.describe("Bounded display polling", () => {
  test("waiting-room polls are bounded over a fixed interval", async ({ page, baseURL }) => {
    test.skip(!localDisplayFixtures, "Requires isolated local display fixtures");
    await pairFixture(page, baseURL!);
    let publicCalls = 0;
    await page.route("**/api/queue/public**", async (route) => {
      publicCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          clinicDay: "2026-11-30",
          called: [],
          waiting: [],
          recent: [],
          updatedAt: new Date().toISOString(),
          fields: ["ticketCode", "status", "destination", "sequenceNo", "calledAt"],
        }),
      });
    });

    await page.goto("/queue");
    await expect(page.getByRole("heading", { name: /now serving/i })).toBeVisible({
      timeout: 20_000,
    });

    const start = publicCalls;
    await page.waitForTimeout(12_000);
    const delta = publicCalls - start;

    // 4s interval → ~3 polls in 12s; allow small slack, forbid storms
    expect(delta).toBeGreaterThanOrEqual(1);
    expect(delta).toBeLessThanOrEqual(6);
  });
});
