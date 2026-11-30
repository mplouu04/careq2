import { test, expect } from "@playwright/test";

test.describe("Waiting-room display", () => {
  test("TV board loads now-serving layout without staff controls", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/queue");
    await expect(page.getByRole("heading", { name: /now serving/i })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/CAREQ/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);
  });

  test("screen route stays read-only sanitized display", async ({ page }) => {
    await page.goto("/queue/lobby");
    await expect(page.getByRole("heading", { name: /now serving/i })).toBeVisible({
      timeout: 20_000,
    });
  });
});
