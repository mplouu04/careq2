import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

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

async function loginApi(
  request: import("@playwright/test").APIRequestContext,
  email: string
) {
  let status = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await request.post("/api/auth/login", {
      data: { email, password: PASSWORD },
      timeout: 60_000,
    });
    status = res.status();
    if (status !== 429) return status;
    await new Promise((r) => setTimeout(r, 12_000));
  }
  return status;
}

test.describe("CF-08 admin desk separation", () => {
  test.skip(!LOCAL || !SERVICE || !PASSWORD, "Requires local Supabase + staff password");
  test.setTimeout(180_000);

  test("admin login payload role; UI default is not desk booking", async ({ page }) => {
    await page.request.post("/api/auth/logout");
    let role: string | undefined;
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await page.request.post("/api/auth/login", {
        data: { email: "fictional.admin@careq.local", password: PASSWORD },
      });
      if (res.status() === 429) {
        await page.waitForTimeout(12_000);
        continue;
      }
      expect(res.status()).toBe(200);
      role = ((await res.json()) as { staff?: { role?: string } }).staff?.role;
      break;
    }
    expect(role).toBe("admin");

    // Already authenticated: booking must bounce to /admin (not reception desk).
    await page.goto("/dashboard/booking");
    await expect(page).toHaveURL(/\/admin/, { timeout: 20_000 });
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: /^arrival$/i })).toHaveCount(0);

    await page.request.post("/api/auth/logout");
    await page.goto("/login");
    await expect(page.locator("#loginEmail")).toBeVisible({ timeout: 20_000 });
    await page.locator("#loginEmail").fill("fictional.admin@careq.local");
    await page.locator("#loginPassword").fill(PASSWORD);
    await page.getByRole("button", { name: /^login$/i }).click();
    await expect(page).toHaveURL(/\/admin/, { timeout: 20_000 });
  });

  test("direct API: admin forbidden on desk mutations; receptionist allowed confirm path gated", async ({
    request,
  }) => {
    const db = createClient(URL, SERVICE, { auth: { persistSession: false } });
    const { data: svc } = await db.from("clinic_services").select("id").eq("code", "GEN").single();
    const patientId = randomUUID();
    await db.from("patients").insert({
      id: patientId,
      first_name: "Cf08",
      last_name: "AdminDeny",
      date_of_birth: "1990-01-01",
      sex: "X",
    });

    expect(await loginApi(request, "fictional.admin@careq.local")).toBe(200);

    const arrive = await request.post("/api/visits/arrival", {
      data: {
        action: "confirm",
        patientId,
        serviceId: svc!.id,
        idempotencyKey: `cf08-admin-${patientId}`,
      },
    });
    expect(arrive.status()).toBe(403);

    const register = await request.post("/api/staff/patients", {
      data: {
        firstName: "Nope",
        lastName: "Admin",
        dateOfBirth: "1991-02-02",
      },
    });
    expect(register.status()).toBe(403);

    const link = await request.post("/api/staff/patients/link-email", {
      data: { patientId, email: `cf08-${patientId.slice(0, 8)}@example.test` },
    });
    expect(link.status()).toBe(403);

    const book = await request.post("/api/appointments", {
      data: {
        action: "book",
        patientId,
        slotId: randomUUID(),
        serviceId: svc!.id,
        idempotencyKey: `cf08-book-${patientId}`,
      },
    });
    expect(book.status()).toBe(403);

    const progress = await request.post("/api/queue/staff", {
      data: {
        action: "progress",
        ticketId: randomUUID(),
        expectedStatus: "waiting",
        nextStatus: "called",
      },
    });
    expect(progress.status()).toBe(403);

    const queueGet = await request.get("/api/queue/staff");
    expect(queueGet.status()).toBe(200);

    await request.post("/api/auth/logout");
    expect(await loginApi(request, "fictional.reception@careq.local")).toBe(200);
    const signals = await request.get("/api/visits/arrival");
    expect(signals.status()).toBe(200);
  });
});
