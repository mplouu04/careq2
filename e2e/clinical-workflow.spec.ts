import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";

for (const file of [".env.local", ".env.local.staff"]) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

function staffPassword(): string | null {
  const fromEnv = process.env.STAFF_LOCAL_PASSWORD?.trim();
  return fromEnv || null;
}

async function staffLogin(
  page: import("@playwright/test").Page,
  email: string,
  password: string
) {
  // Real staff Auth via API (sets httpOnly session cookies). Avoids flaky form races.
  let status = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await page.request.post("/api/auth/login", {
      data: { email, password },
      timeout: 60_000,
    });
    status = res.status();
    if (status !== 429) break;
    await page.waitForTimeout(12_000);
  }
  expect(status, `login status for ${email}`).toBe(200);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

test.describe("Authenticated clinical workflow", () => {
  // Load password inside describe so skip reflects file-backed env after Playwright boot.
  const password = staffPassword();
  test.skip(!password, "Requires .env.local.staff STAFF_LOCAL_PASSWORD");
  test.setTimeout(120_000);

  test("receptionist can open arrival and queue surfaces", async ({ page }) => {
    await staffLogin(page, "fictional.reception@careq.local", password!);
    await page.goto("/dashboard/arrivals");
    await expect(page.getByRole("heading", { name: /^arrivals$/i })).toBeVisible();
    await page.goto("/dashboard/queue");
    await expect(page.getByRole("heading", { name: /today’s queue|today's queue/i })).toBeVisible();
    await expect(page.getByText(/loading queue/i)).toHaveCount(0, { timeout: 30_000 });
    // Desk sees queue but call-next is clinical-only (matches POST /api/queue/staff).
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);
  });

  test("admin lands on /admin and has no reception desk", async ({ page }) => {
    await staffLogin(page, "fictional.admin@careq.local", password!);
    // staffLogin navigates to /dashboard; CF-08 admin home is /admin — open it explicitly.
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin/);
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: /operations queue|queue/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^arrival$/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /confirm arrival and issue ticket/i })
    ).toHaveCount(0);
  });

  test("walk-in search UI is available without UUID typing as primary path", async ({
    page,
  }) => {
    await staffLogin(page, "fictional.reception@careq.local", password!);
    await page.goto("/dashboard/arrivals");
    await expect(page.getByLabel(/find patient/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /search/i })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /confirm arrival and issue ticket/i })
    ).toBeVisible();
  });

  test("reception reviews a duplicate and confirms identity before selecting", async ({ page }) => {
    await staffLogin(page, "fictional.reception@careq.local", password!);
    const lastName = `Fictional ${randomUUID().slice(0, 8)}`;
    const result = await page.request.post("/api/staff/patients", {
      data: { firstName: "Desk", lastName, dateOfBirth: "1983-03-14" },
    });
    expect(result.ok()).toBe(true);
    const { patientNumber }: { patientNumber: string } = await result.json();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/dashboard/patients");
    await page.getByRole("button", { name: "Register new patient" }).click();
    await page.getByLabel("First name").fill("Desk");
    await page.getByLabel("Last name").fill(lastName);
    await page.getByLabel("Date of birth").fill("1983-03-14");
    await page.getByRole("button", { name: "Create patient" }).click();
    await expect(page.getByLabel("Why is this a different patient?")).toBeVisible();
    await expect(page.getByText(patientNumber, { exact: false })).toBeVisible();
    await page.screenshot({ path: ".hallmark/screens/identity/reception-review-1440.png", fullPage: true });
    await page.getByRole("button", { name: new RegExp(patientNumber) }).click();
    await expect(page.getByRole("link", { name: "Book or manage appointments" })).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm identity and select" }).click();
    await expect(page.getByRole("link", { name: "Book or manage appointments" })).toBeVisible();
    await page.getByRole("button", { name: "Change", exact: true }).click();
    await page.getByLabel("Find patient").fill(patientNumber);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(patientNumber) })).toBeVisible();
  });

  test("nurse and doctor reach clinical queue without arrival desk", async ({ page }) => {
    await staffLogin(page, "fictional.nurse@careq.local", password!);
    await expect(page.getByRole("heading", { name: /nurse station/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /arrival/i })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Nursing" }).getByRole("link", { name: "Assessment queue" }).click();
    await expect(page.getByRole("button", { name: /call next/i })).toBeVisible({
      timeout: 30_000,
    });

    await staffLogin(page, "fictional.doctor@careq.local", password!);
    await expect(page.getByRole("heading", { name: "Doctor station", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Consultation queue", exact: true }).click();
    await expect(page.getByText(/loading queue/i)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole("button", { name: /call next/i })).toBeVisible({
      timeout: 30_000,
    });
  });
});
