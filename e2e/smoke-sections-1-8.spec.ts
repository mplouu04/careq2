import { test, expect } from "@playwright/test";

/**
 * CF-06: legacy smoke sections now assert canonical redirects and patient surfaces.
 * Authenticated clinic workflow remains CF-07.
 */
test.describe("Smoke §1 — Registration (retired → verify)", () => {
  test("1.1 visit redirects to home hub", async ({ page }) => {
    await page.goto("/visit");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: /book a visit/i })).toBeVisible();
  });

  test("1.2 registration redirects to email verify", async ({ page }) => {
    await page.goto("/registration");
    await expect(page).toHaveURL(/\/patient\/verify/);
    await expect(page.getByRole("heading", { name: /verify your email/i })).toBeVisible();
  });
});

test.describe("Smoke §2 — Patient Search (retired → verify)", () => {
  test("2.1 DOB+phone lookup redirects to email verify", async ({ page }) => {
    await page.goto("/patient-search");
    await expect(page).toHaveURL(/\/patient\/verify/);
    await expect(page.getByLabel(/email/i)).toBeVisible();
  });
});

test.describe("Smoke §3 — Appointment Booking", () => {
  test("3.1 clinic-first book page loads for guests", async ({ page }) => {
    await page.goto("/appointments");
    await expect(page).toHaveURL(/\/patient\/book/);
    await expect(page.getByRole("heading", { name: /book a visit/i })).toBeVisible();
    await expect(page.getByText(/do not need to pick a doctor/i)).toBeVisible();
  });
});

test.describe("Smoke §4 — Check-In (retired → I'm here)", () => {
  test("4.1 check-in redirects to arrival signal", async ({ page }) => {
    await page.goto("/checkin");
    await expect(page).toHaveURL(/\/patient\/here/);
    await expect(page.getByRole("heading", { name: /i.?m here/i })).toBeVisible();
  });
});

test.describe("Smoke §5 — Queue Status", () => {
  test("5.1 status redirects to session track", async ({ page }) => {
    await page.goto("/status?queue=APPT-1");
    await expect(page).toHaveURL(/\/patient\/track/);
  });
});
