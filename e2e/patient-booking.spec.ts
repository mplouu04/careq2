import { test, expect } from "@playwright/test";

test.describe("Patient clinic-first booking UI", () => {
  test("book page is mobile-first and clinic-first", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/patient/book");
    await expect(page.getByRole("heading", { name: /book a visit/i })).toBeVisible();
    await expect(page.getByText(/do not need to pick a doctor/i)).toBeVisible();
  });

  test("unauthenticated state prompts verify without OTP spam copy", async ({ page, context }) => {
    await context.clearCookies();
    await page.goto("/patient/book");
    await expect(page.getByRole("link", { name: /verify email/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/verify your email/i)).toBeVisible();
  });

  test("legacy public appointments redirects to clinic-first book", async ({ page }) => {
    await page.goto("/appointments");
    await expect(page).toHaveURL(/\/patient\/book/);
  });
});
