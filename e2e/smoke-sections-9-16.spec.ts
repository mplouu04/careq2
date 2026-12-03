import { test, expect } from "@playwright/test";
import { loginFixtureStaff } from "./staff-session-fixture";

test.describe("Staff and administrator smoke", () => {
  test("administrator can open clinic management, display pairing, and audit history", async ({ page }) => {
    await loginFixtureStaff(page, "admin");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    const admin = page.getByRole("navigation", { name: "Administrator" });
    await admin.getByRole("link", { name: "Staff", exact: true }).click();
    await expect(page.getByRole("cell", { name: "fictional.admin@careq.local" })).toBeVisible();
    await admin.getByRole("link", { name: "Services", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
    await admin.getByRole("link", { name: "Display", exact: true }).click();
    await expect(page.getByRole("link", { name: "Pair or revoke screens" })).toBeVisible();
    await admin.getByRole("link", { name: "Audit history", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Audit history", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /purge old records/i })).toHaveCount(0);
    expect((await page.request.delete("/api/queue/actions")).status()).toBe(410);
  });

  test("administrator cannot reset queues or open the reception appointment desk", async ({ page }) => {
    await loginFixtureStaff(page, "admin");
    await page.goto("/dashboard/appointments");
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("button", { name: /reset queue|call next/i })).toHaveCount(0);
    expect((await page.request.post("/api/queue/actions", { data: { action: "reset" } })).status()).toBe(410);
  });

  test("staff account creation rejects a short password in the form and API", async ({ page }) => {
    await loginFixtureStaff(page, "admin");
    await page.goto("/admin/staff");
    const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Add staff" }) });
    const password = form.getByLabel("Password");
    await expect(password).toHaveAttribute("minlength", "8");
    const data = {
      action: "register",
      firstName: "Short",
      lastName: "Password",
      email: `short-password.${Date.now()}@example.test`,
      password: "short",
      role: "receptionist",
    };
    const response = await page.request.post("/api/admin/staff", { data });
    expect(response.status()).toBe(400);
    const staff = await page.request.get("/api/admin/staff");
    expect(staff.ok()).toBe(true);
    expect((await staff.json()).staff).not.toEqual(expect.arrayContaining([expect.objectContaining({ email: data.email })]));
  });

  test("unauthenticated dashboard requests go to sign-in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("receptionist cannot open the administrator workspace or staff API", async ({ page }) => {
    await loginFixtureStaff(page, "reception");
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/dashboard$/);
    expect((await page.request.get("/api/admin/staff")).status()).toBe(403);
  });
});
