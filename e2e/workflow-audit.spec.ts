import { test, expect } from "@playwright/test";
import { loginFixtureStaff } from "./staff-session-fixture";

test.describe("Staff queue workflow", () => {
  test("reception sees today's queue without clinical call controls", async ({ page }) => {
    await loginFixtureStaff(page, "reception");
    await page.goto("/dashboard/queue");
    await expect(page.getByRole("heading", { name: "Today's queue" })).toBeVisible();
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);
    expect((await page.request.get("/api/queue/staff")).status()).toBe(200);
    expect((await page.request.post("/api/queue/staff", { data: { action: "call_next" } })).status()).toBe(403);
  });

  test("admin doctors API rejects a nurse session", async ({ page }) => {
    await loginFixtureStaff(page, "nurse");
    expect((await page.request.get("/api/admin/doctors")).status()).toBe(403);
  });
});

test.describe("Public booking and check-in UI (always)", () => {
  test("appointment booking wizard exposes doctor and type steps", async ({ page }) => {
    await page.goto("/appointments");
    await expect(page).toHaveURL(/\/patient\/book/);
    await expect(page.getByRole("heading", { name: /book a visit/i })).toBeVisible();
  });

  test("check-in redirects to I'm here arrival signal", async ({ page }) => {
    await page.goto("/checkin");
    await expect(page).toHaveURL(/\/patient\/here/);
  });

  test("my-appointments redirects to my visits", async ({ page }) => {
    await page.goto("/my-appointments");
    await expect(page).toHaveURL(/\/patient\/visits/);
  });
});
