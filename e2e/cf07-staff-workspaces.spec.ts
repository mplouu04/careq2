import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

/**
 * CF-07 staff workspace journeys: reception search/register/arrival/booking,
 * nurse/doctor role surfaces, auth boundaries.
 */

for (const file of [".env.local", ".env.local.staff"]) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const PASSWORD = process.env.STAFF_LOCAL_PASSWORD ?? "";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):54321/.test(URL);

async function login(
  page: import("@playwright/test").Page,
  email: string
) {
  let status = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await page.request.post("/api/auth/login", {
      data: { email, password: PASSWORD },
      timeout: 60_000,
    });
    status = res.status();
    if (status !== 429) break;
    await page.waitForTimeout(12_000);
  }
  expect(status).toBe(200);
  const home = email.includes(".admin@") ? "/admin" : "/dashboard";
  await page.goto(home);
  await expect(page).toHaveURL(home);
}

async function apiLogin(request: import("@playwright/test").APIRequestContext, email: string) {
  let status = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    status = (await request.post("/api/auth/login", { data: { email, password: PASSWORD } })).status();
    if (status !== 429) break;
    await new Promise((r) => setTimeout(r, 12_000));
  }
  expect(status, `login ${email}`).toBe(200);
}

test.describe("CF-07 staff workspaces", () => {
  test.skip(!LOCAL || !SERVICE || !PASSWORD, "Requires local Supabase + staff password");
  test.setTimeout(180_000);

  test("reception: services load without search; register, arrive, ticket", async ({
    page,
  }) => {
    await login(page, "fictional.reception@careq.local");
    await page.goto("/dashboard/arrivals");
    await expect(page.getByRole("heading", { name: /^arrivals$/i })).toBeVisible();

    // Services available before search (walk-in select populated).
    const service = page.locator("#service");
    await expect(service).toBeVisible({ timeout: 20_000 });
    await expect(service.locator("option")).not.toHaveCount(0, { timeout: 20_000 });

    await page.getByRole("button", { name: /register new patient/i }).click();
    const tag = randomUUID().slice(0, 6);
    await page.locator("#regFirst").fill("Riley");
    await page.locator("#regLast").fill(`Cf07${tag}`);
    await page.locator("#regDob").fill("1988-03-03");
    await page.getByRole("button", { name: /create patient/i }).click();
    await expect(page.getByText(/selected:/i)).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: /confirm arrival and issue ticket/i }).click();
    await expect(page.getByText(/physical arrival confirmed|ticket/i).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator(".text-display-lg").first()).toBeVisible();
  });

  test("reception booking uses patient search not UUID field", async ({ page }) => {
    await login(page, "fictional.reception@careq.local");
    await page.goto("/dashboard/booking");
    await expect(page).toHaveURL(/\/dashboard\/appointments$/);
    await expect(page.getByRole("heading", { name: /^appointments$/i })).toBeVisible();
    await expect(page.getByText(/loading appointments/i)).toHaveCount(0, { timeout: 30_000 });
    await page.getByRole("button", { name: /new appointment/i }).click();
    await expect(page.getByLabel(/find patient/i)).toBeVisible();
    await expect(page.getByPlaceholder(/uuid/i)).toHaveCount(0);
    await expect(page.locator("#staffService")).toBeVisible({ timeout: 20_000 });
  });

  test("reception shell: owner-reviewed nav, overview shortcuts, queue filters", async ({ page }) => {
    await login(page, "fictional.reception@careq.local");
    const nav = page.getByRole("navigation", { name: "Reception" }).first();
    for (const label of ["Overview", "Appointments", "Patients", "Arrivals", "Queue"]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute(
      "aria-current",
      "page"
    );
    await expect(page.getByRole("link", { name: /signaled arrivals/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /confirm arrival and issue ticket/i })).toHaveCount(0);

    await nav.getByRole("link", { name: "Queue", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/queue$/);
    await expect(page.getByRole("group", { name: /filter by status/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);

    await nav.getByRole("link", { name: "Patients", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/patients$/, { timeout: 30_000 });
    await expect(page.getByLabel(/find patient/i)).toBeVisible({ timeout: 30_000 });
  });

  test("clinic appointment list is receptionist-only", async ({ request }) => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
    await apiLogin(request, "fictional.reception@careq.local");
    const ok = await request.get(`/api/appointments?from=${today}&to=${today}`);
    expect(ok.status()).toBe(200);
    expect(Array.isArray(((await ok.json()) as { appointments: unknown[] }).appointments)).toBe(true);
    expect((await request.get(`/api/appointments?from=${today}&to=2000-01-01`)).status()).toBe(400);

    for (const email of ["fictional.nurse@careq.local", "fictional.admin@careq.local"]) {
      await request.post("/api/auth/logout");
      await apiLogin(request, email);
      expect((await request.get(`/api/appointments?from=${today}&to=${today}`)).status()).toBe(403);
    }
  });

  test("nurse cannot open booking; doctor excluded from arrival", async ({ page }) => {
    await login(page, "fictional.nurse@careq.local");
    await page.goto("/dashboard/booking");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/arrivals");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: /nurse station/i })).toBeVisible();

    await login(page, "fictional.doctor@careq.local");
    await expect(page.getByRole("heading", { name: "Doctor station", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: /arrival/i })).toHaveCount(0);
  });

  test("admin cannot call next; nurse/doctor can", async ({ page }) => {
    await login(page, "fictional.admin@careq.local");
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: /^arrival$/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);

    await login(page, "fictional.nurse@careq.local");
    await page.getByRole("navigation", { name: "Nursing" }).getByRole("link", { name: "Assessment queue" }).click();
    await expect(page.getByRole("button", { name: /call next/i })).toBeVisible({
      timeout: 30_000,
    });
  });

  test("nurse station stays compact and the existing large assessment queue paginates", async ({ page }) => {
    test.skip(process.env.CAREQ_QUEUE_STRESS !== "1", "Requires the existing large fictional queue");
    await login(page, "fictional.nurse@careq.local");
    await expect(page.getByRole("heading", { name: "With you now" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Next patients" }).getByRole("listitem")).toHaveCount(5);
    await page.getByRole("navigation", { name: "Nursing" }).getByRole("link", { name: "Assessment queue" }).click();
    const pages = page.getByRole("navigation", { name: "Queue pages" });
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(20);
    await expect(pages.getByRole("button", { name: "Previous" })).toBeDisabled();
    const firstTicket = await rows.first().locator("td").first().innerText();
    await pages.getByRole("button", { name: "Next" }).click();
    await expect(pages).toContainText("Page 2 of");
    await expect(rows.first().locator("td").first()).not.toHaveText(firstTicket);
    await pages.getByRole("button", { name: "Previous" }).click();
    await expect(rows.first().locator("td").first()).toHaveText(firstTicket);
  });

  test("full desk→nurse→doctor progression via APIs mirrors UI roles", async ({
    request,
  }) => {
    const db = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const { data: svc } = await db.from("clinic_services").select("id").eq("code", "GEN").single();
    const patientId = randomUUID();
    await db.from("patients").insert({
      id: patientId,
      first_name: "Flow",
      last_name: "Cf07",
      date_of_birth: "1992-01-01",
      sex: "X",
    });

    // Reception login + confirm arrival
    await apiLogin(request, "fictional.reception@careq.local");
    const arrive = await request.post("/api/visits/arrival", {
      data: {
        action: "confirm",
        patientId,
        serviceId: svc!.id,
        idempotencyKey: `cf07-${patientId}`,
      },
    });
    expect(arrive.status()).toBe(200);
    const arrived = (await arrive.json()) as { ticketId: string; ticketCode: string };
    expect(arrived.ticketCode).toBeTruthy();

    // Nurse call next then acknowledge
    await request.post("/api/auth/logout");
    await apiLogin(request, "fictional.nurse@careq.local");
    const call = await request.post("/api/queue/staff", {
      data: { action: "call_next" },
    });
    // May 404 if others ahead — progress our ticket directly if needed
    if (call.status() === 200 || call.status() === 404) {
      const board = await request.get("/api/queue/staff");
      const tickets = ((await board.json()) as { tickets: Array<{ ticketId: string; status: string }> })
        .tickets;
      const mine = tickets.find((t) => t.ticketId === arrived.ticketId);
      if (mine?.status === "waiting") {
        await request.post("/api/queue/staff", {
          data: {
            action: "progress",
            ticketId: mine.ticketId,
            expectedStatus: "waiting",
            nextStatus: "called",
          },
        });
      }
      const ack = await request.post("/api/queue/staff", {
        data: {
          action: "progress",
          ticketId: arrived.ticketId,
          expectedStatus: "called",
          nextStatus: "with_nurse",
        },
      });
      expect([200, 409]).toContain(ack.status());
    }

    // Doctor cannot confirm arrival
    await request.post("/api/auth/logout");
    await apiLogin(request, "fictional.doctor@careq.local");
    const denied = await request.post("/api/visits/arrival", {
      data: {
        action: "confirm",
        patientId,
        serviceId: svc!.id,
        idempotencyKey: `cf07-deny-${patientId}`,
      },
    });
    expect(denied.status()).toBe(403);

    // Admin cannot progress queue
    await request.post("/api/auth/logout");
    await apiLogin(request, "fictional.admin@careq.local");
    const adminProgress = await request.post("/api/queue/staff", {
      data: {
        action: "progress",
        ticketId: arrived.ticketId,
        expectedStatus: "with_nurse",
        nextStatus: "with_doctor",
      },
    });
    expect(adminProgress.status()).toBe(403);
  });
});
