import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

/** CF-09: nurse records + completes assessment, doctor reviews, desk/admin/anon are refused. */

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
const LOCAL = Boolean(process.env.CAREQ_TEST_DATABASE_TOKEN);
const RECEPTION_ID = "00000000-0000-4000-8000-0000000000a2";
const NURSE_ID = "00000000-0000-4000-8000-0000000000a3";
const SHOTS = process.env.CAREQ_PHASE2_SHOTS;

async function captureDoctorScreen(page: Page, screen: string, mobileNavigation = false) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, `${screen}-${width}x${height}.png`) });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${screen} fits ${width}px`).toBe(true);
    if (width === 390 || width === 1440) {
      if (screen === "visit-history") {
        const region = page.getByRole("region", { name: "Completed consultations" });
        expect.soft(await region.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      }
      const violations = await page.evaluate(async () => {
        const audit = globalThis as typeof globalThis & {
          axe: { run: (options: object) => Promise<{ violations: Array<{ id: string }> }> };
        };
        const result = await audit.axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } });
        return result.violations.map(({ id }) => id);
      });
      expect.soft(violations, `${screen} axe at ${width}px`).toEqual([]);
    }
    if (mobileNavigation) {
      const toggle = page.getByRole("button", { name: "Open navigation" });
      if (width < 768) await toggle.click();
      await expect(page.getByRole("navigation", { name: "Consultation" })).toBeVisible();
      await page.screenshot({ path: path.join(SHOTS, `navigation-${width}x${height}.png`) });
      if (width < 768) await page.keyboard.press("Escape");
    }
  }
}

async function login(page: Page, email: string) {
  await page.goto("about:blank");
  await page.request.post("/api/auth/logout");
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
  expect(status, `login ${email}`).toBe(200);
}

async function seedVisitWithNurse() {
  const db = createClient(URL, SERVICE, { auth: { persistSession: false } });
  const { data: svc } = await db.from("clinic_services").select("id").eq("code", "GEN").single();
  const patientId = randomUUID();
  const { error } = await db.from("patients").insert({
    id: patientId,
    first_name: "Assess",
    last_name: `Cf09${patientId.slice(0, 4)}`,
    date_of_birth: "1987-05-05",
    sex: "X",
  });
  if (error) throw error;
  const { data, error: aErr } = await db.rpc("confirm_patient_arrival", {
    p_staff_id: RECEPTION_ID,
    p_patient_id: patientId,
    p_service_id: svc!.id,
    p_idempotency_key: `cf09-e2e-${patientId}`,
  });
  if (aErr) throw aErr;
  const row = (data as Array<{ out_visit_id: string; out_ticket_id: string }>)[0];
  for (const [from, to] of [
    ["waiting", "called"],
    ["called", "with_nurse"],
  ]) {
    const { error: tErr } = await db.rpc("transition_queue_ticket", {
      p_ticket_id: row.out_ticket_id,
      p_expected_status: from,
      p_next_status: to,
      p_staff_id: NURSE_ID,
    });
    if (tErr) throw tErr;
  }
  return { db, visitId: row.out_visit_id, ticketId: row.out_ticket_id };
}

test.describe("CF-09 nursing assessment", () => {
  test.skip(!LOCAL || !SERVICE || !PASSWORD, "Requires local Supabase + staff password");
  test.setTimeout(180_000);

  test("nurse drafts and completes; doctor reviews; desk/admin/anon refused", async ({ page, request }) => {
    const { db, visitId, ticketId } = await seedVisitWithNurse();
    const api = `/api/visits/${visitId}/assessment`;

    expect((await request.get(api)).status()).toBe(401);

    await login(page, "fictional.nurse@careq.local");
    const assessmentReads: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "GET" && new globalThis.URL(request.url()).pathname === api) {
        assessmentReads.push(request.url());
      }
    });
    await page.goto(`/dashboard/assessments/${visitId}`);
    await expect(page.getByRole("heading", { name: /^nursing assessment$/i })).toBeVisible();
    await expect(page.getByRole("region", { name: "Patient", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nurse station", exact: true })).toHaveAttribute("aria-current", "page");
    const complaint = page.getByLabel(/chief complaint/i);
    await expect(complaint).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /^complete assessment$/i }).click();
    await expect(complaint).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "1 field needs attention." })).toBeVisible();
    await complaint.fill("Headache since yesterday");
    await page.getByLabel(/^temperature$/i).fill("37.6");
    const station = await page.context().newPage();
    try {
      const board = station.waitForResponse((response) =>
        new globalThis.URL(response.url()).pathname === "/api/queue/staff" && response.ok());
      await station.goto("/dashboard");
      await board;
      await page.bringToFront();
      await expect(complaint).toHaveValue("Headache since yesterday");
      await expect(page.getByLabel(/^temperature$/i)).toHaveValue("37.6");
      expect(assessmentReads).toEqual([]);
    } finally {
      await station.close();
    }
    if (SHOTS) {
      await page.getByLabel("Systolic", { exact: true }).fill("120");
      await page.getByLabel("Diastolic", { exact: true }).fill("80");
      await page.getByLabel("Weight", { exact: true }).fill("70");
      await page.getByLabel("Height", { exact: true }).fill("175");
      await page.getByLabel("Allergies reported", { exact: true }).check();
      await page.getByLabel("Reported allergies").fill("Penicillin");
      await page.getByLabel("Nursing observations").fill("Patient reports discomfort in bright light.");
    }
    await page.getByRole("button", { name: /save draft/i }).click();
    await expect(page.getByText(/draft saved/i)).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(complaint).toHaveValue("Headache since yesterday");
    await expect(page.getByLabel(/^temperature$/i)).toHaveValue("37.6");
    expect(assessmentReads).toEqual([]);

    await page.getByRole("button", { name: /^complete assessment$/i }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm and send to doctor", exact: true }).click();
    await expect(page.getByText(/patient is waiting for the doctor/i)).toBeVisible({ timeout: 20_000 });
    const { data: ticket } = await db.from("queue_tickets").select("status, ticket_code").eq("id", ticketId).single();
    expect(ticket!.status).toBe("ready_for_doctor");
    await expect(page.getByRole("region", { name: "Patient", exact: true })).toContainText("Waiting for doctor");
    const transition = (expectedStatus: string, nextStatus: string) =>
      page.request.post("/api/queue/transition", { data: { ticketId, expectedStatus, nextStatus } });
    expect((await transition("ready_for_doctor", "completed")).status()).toBe(403);

    await login(page, "fictional.doctor@careq.local");
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Doctor station" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Next patients" })).toBeVisible({ timeout: 30_000 });
    expect(await page.getByRole("region", { name: "Next patients" }).getByRole("listitem").count()).toBeLessThanOrEqual(5);
    await captureDoctorScreen(page, "doctor-station", true);
    await page.getByRole("link", { name: "Consultation queue", exact: true }).click();
    await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
    if (process.env.CAREQ_QUEUE_STRESS === "1") {
      await expect(page.locator("tbody tr")).toHaveCount(20);
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.getByRole("navigation", { name: "Queue pages" })).toContainText("Page 2 of");
    }
    await captureDoctorScreen(page, "consultation-queue");
    await page.getByRole("button", { name: /waiting for doctor/i }).click();
    await page.getByLabel("Filter queue").fill(ticket!.ticket_code);
    const consultation = page.getByRole("table").locator(`a[href="/dashboard/assessments/${visitId}"]`);
    await expect(consultation).toBeVisible();
    await consultation.click();
    await expect(page.getByRole("heading", { name: "Consultation", exact: true })).toBeVisible();
    await expect(page.getByText("Headache since yesterday")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/recorded by/i)).toBeVisible();
    await expect(page.getByText(/not taken/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /save draft|complete assessment/i })).toHaveCount(0);
    expect((await page.request.put(api, { data: { fields: { chief_complaint: "x" } } })).status()).toBe(403);
    await captureDoctorScreen(page, "consultation");
    expect((await transition("ready_for_doctor", "completed")).status()).toBe(403);
    await page.getByRole("button", { name: "Start consultation", exact: true }).click();
    await expect(page.getByRole("button", { name: "Complete visit", exact: true })).toBeVisible();
    await login(page, "fictional.nurse@careq.local");
    expect((await transition("with_doctor", "completed")).status()).toBe(403);
    await login(page, "fictional.doctor@careq.local");
    await page.goto(`/dashboard/assessments/${visitId}`);
    await page.getByRole("button", { name: "Complete visit", exact: true }).click();
    const completion = page.waitForResponse((response) =>
      new globalThis.URL(response.url()).pathname === "/api/queue/staff" &&
      response.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Confirm completion", exact: true }).click();
    expect((await completion).status()).toBe(200);
    await expect(page.getByRole("region", { name: "Patient", exact: true })).toContainText("Completed", { timeout: 20_000 });
    const completed = await db.from("queue_tickets").select("status").eq("id", ticketId).single();
    expect(completed.data?.status).toBe("completed");
    await page.getByRole("link", { name: "Back to visit history", exact: true }).click();
    const history = page.getByRole("table");
    await expect(history.locator(`a[href="/dashboard/assessments/${visitId}"]`)).toBeVisible();
    await captureDoctorScreen(page, "visit-history");

    for (const email of ["fictional.reception@careq.local", "fictional.admin@careq.local"]) {
      await login(page, email);
      expect((await page.request.get(api)).status()).toBe(403);
      await page.goto(`/dashboard/assessments/${visitId}`);
      await expect(page.getByText("Headache since yesterday")).toHaveCount(0);
    }
  });
});
