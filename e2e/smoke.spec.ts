import { test, expect } from "@playwright/test";

/**
 * Smoke tests for CF-06 canonical patient routes and legacy redirects.
 */
test.describe("Public pages smoke", () => {
  test("home page loads task hub", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/CAREQ|Care|Queue/i);
    await expect(page.getByRole("link", { name: /book a visit/i })).toBeVisible();
    await expect(page.getByRole("navigation", { name: /patient tasks/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /staff login/i })).toHaveCount(0);
  });

  test("visit redirects to home", async ({ page }) => {
    await page.goto("/visit");
    await expect(page).toHaveURL(/\/$/);
  });

  test("registration redirects to verify", async ({ page }) => {
    await page.goto("/registration");
    await expect(page).toHaveURL(/\/patient\/verify/);
  });

  test("patient-search redirects to verify", async ({ page }) => {
    await page.goto("/patient-search");
    await expect(page).toHaveURL(/\/patient\/verify/);
  });

  test("check-in redirects to I'm here", async ({ page }) => {
    await page.goto("/checkin");
    await expect(page).toHaveURL(/\/patient\/here/);
  });

  test("my appointments redirects to my visits", async ({ page }) => {
    await page.goto("/my-appointments");
    await expect(page).toHaveURL(/\/patient\/visits/);
  });

  test("status redirects to track", async ({ page }) => {
    await page.goto("/status");
    await expect(page).toHaveURL(/\/patient\/track/);
  });

  test("appointments redirects to clinic-first book", async ({ page }) => {
    await page.goto("/appointments");
    await expect(page).toHaveURL(/\/patient\/book/);
  });

  test("privacy and terms load", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: /privacy/i })).toBeVisible();
    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: /terms/i })).toBeVisible();
  });

  test("unpaired visitors see display setup and cannot read queue data", async ({ page }) => {
    await page.goto("/queue");
    await expect(page.getByRole("heading", { name: /pair this waiting-room screen/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: /now serving/i })).toHaveCount(0);
    expect((await page.request.get("/api/queue/public")).status()).toBe(403);
  });

  test("login page loads staff sign-in form", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /staff sign-in/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /login/i })).toBeVisible();
  });

  test("health API responds with status payload", async ({ request }) => {
    const res = await request.get("/api/health");
    expect([200, 503]).toContain(res.status());
    const body = await res.json();
    expect(body).toHaveProperty("status");
    expect(body).toHaveProperty("timestamp");
  });
});

test.describe("Staff auth gate", () => {
  test("dashboard redirects unauthenticated users to login", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL(/login/);
    expect(page.url()).toContain("/login");
  });

  test("admin redirects unauthenticated users to login", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForURL(/login/);
    expect(page.url()).toContain("/login");
  });
});
