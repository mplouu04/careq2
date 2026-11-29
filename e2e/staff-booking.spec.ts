import { test, expect } from "@playwright/test";

test.describe("Staff-assisted booking UI", () => {
  test("booking page requires staff session", async ({ page }) => {
    await page.goto("/dashboard/booking");
    await expect(page).toHaveURL(/\/login/);
  });
});
