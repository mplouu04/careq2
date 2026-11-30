import { test, expect } from "@playwright/test";

test.describe("Patient clinic-first booking UI", () => {
  test("book page is mobile-first and clinic-first", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/patient/book");
    await expect(page.getByRole("heading", { name: /book a visit/i })).toBeVisible();
    await expect(page.getByText(/do not need to pick a doctor/i)).toBeVisible();
  });

  test("guests can browse times and are prompted to verify before reserve", async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await page.goto("/patient/book");
    await expect(page.getByText(/not reserved yet|verify your email to complete/i)).toBeVisible({
      timeout: 15_000,
    });
    // Disabled until a slot is chosen; becomes a link once a time is selected.
    await expect(page.getByRole("button", { name: /verify email to reserve/i })).toBeVisible();
  });

  test("legacy public appointments redirects to clinic-first book", async ({ page }) => {
    await page.goto("/appointments");
    await expect(page).toHaveURL(/\/patient\/book/);
  });

  test("homepage has no staff login link", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /staff login/i })).toHaveCount(0);
  });
});
