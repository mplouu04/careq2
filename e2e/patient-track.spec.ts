import { test, expect } from "@playwright/test";

test.describe("Patient tracking UI", () => {
  test("track page is mobile-first and prompts verify when logged out", async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/patient/track", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /your visit/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /verify email/i })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("legacy status redirects to authenticated track", async ({ page }) => {
    await page.goto("/status/Q-001", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/patient\/track/);
  });
});
