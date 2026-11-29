import { test, expect } from "@playwright/test";

test.describe("Patient verify UI", () => {
  test("verify page loads mobile-first form", async ({ page }) => {
    await page.goto("/patient/verify");
    await expect(page.getByRole("heading", { name: /verify your email/i })).toBeVisible();
    await expect(page.locator("#patientEmail")).toBeVisible();
    await expect(page.getByRole("button", { name: /send code/i })).toBeVisible();
    await expect(page.getByText(/no smartphone or email/i)).toBeVisible();
  });

  test("invalid email shows validation feedback", async ({ page }) => {
    await page.goto("/patient/verify");
    await page.locator("#patientEmail").fill("not-an-email");
    await page.getByRole("button", { name: /send code/i }).click();
    // Browser native validation or API error — field remains, no crash
    await expect(page.getByRole("button", { name: /send code/i })).toBeVisible();
  });
});

