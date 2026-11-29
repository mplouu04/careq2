import { test, expect } from "@playwright/test";

test.describe("Staff arrival and queue UI", () => {
  test("dashboard arrival/queue requires staff login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("booking page still requires staff session", async ({ page }) => {
    await page.goto("/dashboard/booking");
    await expect(page).toHaveURL(/\/login/);
  });
});
