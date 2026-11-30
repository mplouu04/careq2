import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";

function staffPassword(): string | null {
  if (process.env.STAFF_LOCAL_PASSWORD) return process.env.STAFF_LOCAL_PASSWORD;
  const p = path.join(process.cwd(), ".env.local.staff");
  if (!fs.existsSync(p)) return null;
  return (
    fs.readFileSync(p, "utf8").match(/^STAFF_LOCAL_PASSWORD=(.+)$/m)?.[1]?.trim() ?? null
  );
}

async function staffLogin(
  page: import("@playwright/test").Page,
  email: string,
  password: string
) {
  // Real staff Auth via API (sets httpOnly session cookies). Avoids flaky form races.
  const res = await page.request.post("/api/auth/login", {
    data: { email, password },
    timeout: 60_000,
  });
  if (res.status() === 429) {
    test.skip(true, "staff_login rate limited — clear rate_limits or wait window");
  }
  expect(res.status(), `login status for ${email}`).toBe(200);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

test.describe("Authenticated clinical workflow", () => {
  const password = staffPassword();

  test.skip(!password, "Requires .env.local.staff STAFF_LOCAL_PASSWORD");

  test("receptionist can open arrival and queue surfaces", async ({ page }) => {
    await staffLogin(page, "fictional.reception@careq.local", password!);
    await expect(page.getByRole("heading", { name: /arrival/i })).toBeVisible();
    await expect(page.getByText(/today’s queue|today's queue|queue/i).first()).toBeVisible();
    await expect(page.getByText(/loading queue/i)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole("button", { name: /call next/i })).toBeVisible({
      timeout: 30_000,
    });
  });

  test("admin sees arrival but not clinical call-next", async ({ page }) => {
    await staffLogin(page, "fictional.admin@careq.local", password!);
    await expect(page.getByRole("heading", { name: /arrival/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);
  });

  test("walk-in search UI is available without UUID typing as primary path", async ({
    page,
  }) => {
    await staffLogin(page, "fictional.reception@careq.local", password!);
    await expect(page.getByLabel(/find patient/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /search/i })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /confirm arrival and issue ticket/i })
    ).toBeVisible();
  });

  test("nurse and doctor reach clinical queue without arrival desk", async ({ page }) => {
    await staffLogin(page, "fictional.nurse@careq.local", password!);
    await expect(page.getByRole("heading", { name: /^queue$/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /arrival/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /call next/i })).toBeVisible();

    await staffLogin(page, "fictional.doctor@careq.local", password!);
    await expect(page.getByRole("heading", { name: /^queue$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /call next/i })).toBeVisible();
  });
});
