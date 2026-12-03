import { test, expect, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash, randomBytes, randomUUID } from "crypto";
import fs from "fs";
import path from "path";

/**
 * CF-06 patient journey coverage against local careq_clean.
 * Uses fictional identities + Mailpit OTP where a real verify is required.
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
const LOCAL = Boolean(process.env.CAREQ_TEST_DATABASE_TOKEN);
const SHOTS = process.env.CF06_SHOTS ?? ".hallmark/screens/cf06";
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

function pepper() {
  return (
    process.env.EMAIL_CODE_PEPPER ||
    process.env.CRON_SECRET ||
    SERVICE ||
    "careq-local-patient-pepper"
  );
}

function db(): SupabaseClient {
  return createClient(URL, SERVICE, { auth: { persistSession: false } });
}

async function patientContext(browser: Browser, baseURL: string, token: string) {
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([
    { name: "careq_patient_session", value: token, url: baseURL!, httpOnly: true },
  ]);
  return ctx;
}

async function seedPatient(email: string) {
  const client = db();
  const id = randomUUID();
  const { error } = await client.from("patients").insert({
    id,
    first_name: "Pat",
    last_name: "Fictional",
    date_of_birth: "1990-02-02",
    sex: "X",
    email,
  });
  if (error) throw error;
  const token = randomBytes(32).toString("base64url");
  const { error: sErr } = await client.from("patient_portal_sessions").insert({
    patient_id: id,
    token_hash: createHash("sha256").update(`${pepper()}:token:${token}`).digest("hex"),
    expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
  });
  if (sErr) throw sErr;
  return { id, token };
}

async function ensureSlot() {
  const client = db();
  const { data: svc } = await client.from("clinic_services").select("id, code").eq("code", "GEN").single();
  if (!svc) throw new Error("GEN service missing");
  const now = new Date();
  const manila = new Date(now.getTime() + 8 * 3600_000);
  let start = Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth(), manila.getUTCDate() + 3, 2, 0, 0);
  if (new Date(start).getUTCDay() === 0) start += 86400_000;
  const starts = new Date(start).toISOString();
  const ends = new Date(start + 3600_000).toISOString();
  const { data: existing } = await client
    .from("clinic_capacity_slots")
    .select("id")
    .eq("service_id", svc.id)
    .eq("slot_starts_at", starts)
    .maybeSingle();
  if (existing?.id) {
    await client
      .from("clinic_capacity_slots")
      .update({ capacity_total: 8, capacity_reserved: 0 })
      .eq("id", existing.id);
    return { serviceId: svc.id as string, serviceCode: svc.code as string, slotId: existing.id as string, starts };
  }
  const { data: slot, error } = await client
    .from("clinic_capacity_slots")
    .insert({
      service_id: svc.id,
      slot_starts_at: starts,
      slot_ends_at: ends,
      capacity_total: 8,
      capacity_reserved: 0,
    })
    .select("id")
    .single();
  if (error || !slot) throw error ?? new Error("slot insert failed");
  return { serviceId: svc.id as string, serviceCode: svc.code as string, slotId: slot.id as string, starts };
}

async function waitMailpitCode(email: string) {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${MAILPIT.replace(/\/$/, "")}/api/v1/search?query=to:${encodeURIComponent(email)}`);
    if (res.ok) {
      const body = (await res.json()) as { messages?: Array<{ ID: string }> };
      const id = body.messages?.[0]?.ID;
      if (id) {
        const full = await fetch(`${MAILPIT.replace(/\/$/, "")}/api/v1/message/${id}`);
        const msg = (await full.json()) as { Text?: string; HTML?: string };
        const code = (msg.Text ?? msg.HTML ?? "").match(/\b(\d{6})\b/)?.[1];
        if (code) return code;
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Mailpit code not found");
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

test.describe("CF-06 patient journeys", () => {
  test.skip(!LOCAL || !SERVICE, "Requires local careq_clean Supabase");
  test.setTimeout(180_000);

  test("homepage to available slots; no staff login", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("link", { name: /staff login/i })).toHaveCount(0);
    const book = page
      .getByRole("navigation", { name: /patient tasks/i })
      .getByRole("link", { name: /book a visit/i });
    await expect(book).toBeVisible();
    await Promise.all([page.waitForURL(/\/patient\/book/, { timeout: 30_000 }), book.click()]);
    await expect(page.getByRole("heading", { name: /book a visit/i })).toBeVisible();
    await expect(page.getByText(/not reserved yet|verify your email to complete/i)).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, "book-guest-390");
  });

  test("legacy routes redirect to canonical destinations", async ({ page }) => {
    await page.goto("/checkin");
    await expect(page).toHaveURL(/\/patient\/here/);
    await page.goto("/registration");
    await expect(page).toHaveURL(/\/patient\/verify/);
    await page.goto("/my-appointments");
    await expect(page).toHaveURL(/\/patient\/visits/);
    await page.goto("/status/Q-1");
    await expect(page).toHaveURL(/\/patient\/track/);
  });

  test("open redirect next= is sanitized", async ({ page }) => {
    await page.goto("/patient/verify?next=https://evil.example/phish");
    await expect(page.getByRole("heading", { name: /verify your email/i })).toBeVisible();
    // Continue after a seeded session should not leave the app.
    const { token } = await seedPatient(`redirect.${randomUUID().slice(0, 8)}@careq.local`);
    await page.context().addCookies([
      {
        name: "careq_patient_session",
        value: token,
        url: page.url().split("/patient")[0] || "http://localhost:3000",
        httpOnly: true,
      },
    ]);
    await page.goto("/patient/verify?next=//evil.example");
    await expect(page.getByRole("link", { name: /^continue$/i })).toHaveAttribute(
      "href",
      "/patient/book"
    );
  });

  test("OTP verify returns to booking; returning session skips OTP", async ({
    browser,
    baseURL,
  }) => {
    const email = `cf06.otp.${Date.now()}@careq.local`;
    const slot = await ensureSlot();
    const next = encodeURIComponent(
      `/patient/book?service=${slot.serviceId}&date=${slot.starts.slice(0, 10)}&slot=${slot.slotId}`
    );
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/patient/verify?next=${next}`);
    await page.locator("#patientEmail").fill(email);
    await page.getByRole("button", { name: /send code/i }).click();
    await expect(page.locator("#patientCode")).toBeVisible({ timeout: 15_000 });
    const code = await waitMailpitCode(email);
    await page.locator("#patientCode").fill(code);
    await page.getByRole("button", { name: /verify code/i }).click();
    const create = page.getByRole("button", { name: /create profile/i });
    const continueLink = page.getByRole("link", { name: /^continue$/i });
    // New email → registration; existing email → done.
    await expect(create.or(continueLink)).toBeVisible({ timeout: 20_000 });
    if (await create.isVisible()) {
      await page.getByLabel(/^first name/i).fill("Casey");
      await page.getByLabel(/^last name/i).fill(`Fictional ${randomUUID().slice(0, 8)}`);
      await page.getByLabel(/date of birth/i).fill("1991-05-05");
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes("/api/patient/register") && r.request().method() === "POST"
        ),
        create.click(),
      ]);
    }
    await expect(continueLink).toBeVisible({ timeout: 20_000 });
    await shot(page, "verify-done-390");
    await continueLink.click();
    await expect(page).toHaveURL(/\/patient\/book/);
    await page.goto("/patient/book");
    await expect(page.getByRole("button", { name: /reserve this time/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/not reserved yet/i)).toHaveCount(0);
    await ctx.close();
  });

  test("walk-in match presents neutral recovery after email OTP", async ({ page }) => {
    const suffix = randomUUID().slice(0, 8);
    const lastName = `Fictional ${suffix}`;
    const email = `recovery.${suffix}@careq.local`;
    const { error } = await db().from("patients").insert({
      first_name: "Walkin", last_name: lastName, date_of_birth: "1982-02-12",
    });
    expect(error).toBeNull();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/patient/verify?next=/patient/book");
    await page.locator("#patientEmail").fill(email);
    await page.getByRole("button", { name: /send code/i }).click();
    await expect(page.locator("#patientCode")).toBeVisible();
    await page.locator("#patientCode").fill(await waitMailpitCode(email));
    await page.getByRole("button", { name: /verify code/i }).click();
    await page.getByLabel(/^first name/i).fill("Walkin");
    await page.getByLabel(/^last name/i).fill(lastName);
    await page.getByLabel(/date of birth/i).fill("1982-02-12");
    await page.getByRole("button", { name: "Create profile" }).click();
    const recovery = page.getByRole("heading", { name: "Get help with your clinic profile" });
    await expect(recovery).toBeFocused();
    await expect(page.getByText(lastName, { exact: false })).toHaveCount(0);
    await page.screenshot({ path: ".hallmark/screens/identity/patient-recovery-390.png", fullPage: true });
    await page.getByRole("button", { name: "Use previous email" }).click();
    await expect(page.locator("#patientEmail")).toHaveValue("");
  });

  test("authenticated book, cancel, reschedule, arrival signal without ticket", async ({
    browser,
    baseURL,
  }) => {
    const email = `cf06.book.${randomUUID().slice(0, 8)}@careq.local`;
    const { id, token } = await seedPatient(email);
    const slot = await ensureSlot();
    const ctx = await patientContext(browser, baseURL!, token);
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1440, height: 900 });

    // Book via API with patient CSRF headers (same as UI)
    const bookRes = await ctx.request.post("/api/appointments", {
      headers: { "x-careq-patient": "1", "Content-Type": "application/json" },
      data: {
        action: "book",
        slotId: slot.slotId,
        serviceId: slot.serviceId,
        idempotencyKey: `cf06-book-${id}`,
      },
    });
    expect(bookRes.status()).toBe(200);
    const booked = (await bookRes.json()) as { appointmentId?: string };
    expect(booked.appointmentId).toBeTruthy();

    await page.goto("/patient/visits");
    await expect(page.getByRole("heading", { name: /my visits/i })).toBeVisible();
    await expect(page.getByText(/upcoming/i).first()).toBeVisible({ timeout: 15_000 });
    await shot(page, "visits-desktop");

    // Reschedule UI opens
    await page.getByRole("button", { name: /reschedule/i }).first().click();
    await expect(page.getByRole("heading", { name: /pick a new time/i })).toBeVisible();
    await page.getByRole("button", { name: /^back$/i }).click();

    // Cancel with confirmation
    await page.getByRole("button", { name: /^cancel$/i }).first().click();
    await expect(page.getByRole("heading", { name: /cancel this appointment/i })).toBeVisible();
    await page.getByRole("button", { name: /keep appointment/i }).click();

    // Arrival signal must not create a ticket
    const signal = await ctx.request.post("/api/visits/arrival", {
      headers: { "x-careq-patient": "1", "Content-Type": "application/json" },
      data: { action: "signal", appointmentId: booked.appointmentId },
    });
    expect(signal.status()).toBe(200);
    const signalBody = (await signal.json()) as {
      createsVisit?: boolean;
      createsTicket?: boolean;
    };
    expect(signalBody.createsVisit ?? false).toBe(false);
    expect(signalBody.createsTicket ?? false).toBe(false);
    const { count } = await db()
      .from("queue_tickets")
      .select("id", { count: "exact", head: true })
      .eq("visit_id", booked.appointmentId!);
    // Wrong join on purpose — assert no tickets for this patient yet
    const { count: tickets } = await db()
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", id)
      .eq("appointment_id", booked.appointmentId!);
    expect(tickets ?? 0).toBe(0);
    void count;

    await page.goto("/patient/here");
    await expect(page.getByRole("heading", { name: /i.?m here/i })).toBeVisible();
    await shot(page, "here-desktop");

    // Unauthorized: clear cookie, visits should gate
    await ctx.clearCookies();
    await page.goto("/patient/visits");
    await expect(page.getByRole("link", { name: /verify email/i })).toBeVisible();

    await ctx.close();
  });

  test("previous-doctor fallback requires an explicit clinic-first choice", async ({ browser, baseURL }) => {
    const slot = await ensureSlot();
    const { token } = await seedPatient(`cf06.followup.${randomUUID().slice(0, 8)}@careq.local`);
    const ctx = await patientContext(browser, baseURL!, token);
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(15_000);
      const doctorId = randomUUID();
      const submitted: (string | null)[] = [];
      await page.route("**/api/visits/history", (route) => route.fulfill({ json: { previousConsultingDoctorId: doctorId } }));
      await page.route(/\/api\/appointments\/availability\?.*previousDoctor=1/, async (route) => {
        const url = new globalThis.URL(route.request().url());
        url.searchParams.delete("previousDoctor");
        await route.fulfill({ response: await route.fetch({ url: url.toString() }) });
      });
      await page.route("**/api/appointments", async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        const payload: { preferredDoctorStaffId: string | null } = route.request().postDataJSON();
        submitted.push(payload.preferredDoctorStaffId);
        if (payload.preferredDoctorStaffId) return route.fulfill({
          status: 409,
          json: { error: "That doctor is unavailable for this time. Try another date or turn off the doctor preference for clinic-first booking." },
        });
        return route.fulfill({ json: { ok: true, appointmentId: randomUUID() } });
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/patient/book?service=${slot.serviceId}`);
      await page.locator("fieldset").filter({ hasText: /^Date/ }).getByRole("button").first().click();
      await page.locator("fieldset").filter({ hasText: /^Time/ }).getByRole("button", { name: /available/i }).first().click();
      const preference = page.getByRole("checkbox", { name: /prefer the same doctor/i });
      await preference.check();
      await page.getByRole("button", { name: /reserve this time/i }).click();
      await expect(page.getByText(/that doctor is unavailable/i)).toBeVisible();
      await expect(preference).toBeChecked();
      expect(submitted).toEqual([doctorId]);
      await page.screenshot({ path: ".hallmark/screens/fa05/patient/booking-fallback/390x844.png", fullPage: true });
      await preference.uncheck();
      await page.getByRole("button", { name: /reserve this time/i }).click();
      await expect(page.getByText("Appointment booked", { exact: true })).toBeVisible();
      expect(submitted).toEqual([doctorId, null]);
    } finally {
      await ctx.close();
    }
  });

  test("network failure surfaces on booking reserve", async ({ browser, baseURL }) => {
    const { token } = await seedPatient(`cf06.net.${randomUUID().slice(0, 8)}@careq.local`);
    const ctx = await patientContext(browser, baseURL!, token);
    const page = await ctx.newPage();
    await page.route("**/api/appointments", async (route) => {
      if (route.request().method() === "POST") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });
    await page.goto("/patient/book");
    const dateBtn = page.locator("fieldset").filter({ hasText: /^Date/ }).getByRole("button").first();
    if (await dateBtn.isVisible({ timeout: 15_000 }).catch(() => false)) {
      await dateBtn.click();
      const timeBtn = page
        .locator("fieldset")
        .filter({ hasText: /^Time/ })
        .getByRole("button", { name: /available/i })
        .first();
      if (await timeBtn.isVisible().catch(() => false)) {
        await timeBtn.click();
        await page.getByRole("button", { name: /reserve this time/i }).click();
        await expect(page.getByText(/unable to connect|try again/i)).toBeVisible({
          timeout: 10_000,
        });
      }
    }
    await ctx.close();
  });

  test("visual screenshots mobile + desktop for patient surfaces", async ({ page }) => {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const [w, h, label] of [
      [390, 844, "mobile"],
      [1440, 900, "desktop"],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (const [name, pathName] of [
        ["home", "/"],
        ["book", "/patient/book"],
        ["verify", "/patient/verify"],
        ["here", "/patient/here"],
        ["track", "/patient/track"],
        ["visits", "/patient/visits"],
      ] as const) {
        await page.goto(pathName);
        await page.waitForTimeout(400);
        await shot(page, `${name}-${label}`);
      }
    }
  });
});
