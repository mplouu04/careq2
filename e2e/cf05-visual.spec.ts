import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes, randomUUID } from "crypto";
import fs from "fs";
import path from "path";

/**
 * CF-05 rendered inspection: screenshots + overflow at the required viewports.
 * Data is fictional and created through the same RPCs staff use; staff sign in
 * through the real /api/auth/login. Screens land in CF05_SHOTS (gitignored).
 */

for (const file of [".env.local", ".env.local.staff"]) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

const SHOTS = process.env.CF05_SHOTS ?? ".hallmark/screens/after";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const PASSWORD = process.env.STAFF_LOCAL_PASSWORD ?? "";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):54321/.test(SUPABASE_URL);

const STAFF = {
  reception: "00000000-0000-4000-8000-0000000000a2",
  nurse: "00000000-0000-4000-8000-0000000000a3",
};

const ALL_VIEWPORTS = [
  [320, 568],
  [375, 667],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
  [3840, 2160],
] as const;
const SHOT_VIEWPORTS = [
  [390, 844],
  [768, 1024],
  [1440, 900],
] as const;
const TV_VIEWPORTS = [
  [1280, 800],
  [1920, 1080],
  [3840, 2160],
] as const;

type Screen = { name: string; path: string; role?: Role; patient?: boolean; tv?: boolean };
type Role = "reception" | "nurse" | "doctor" | "admin";

const SCREENS: Screen[] = [
  { name: "landing", path: "/" },
  { name: "privacy", path: "/privacy" },
  { name: "terms", path: "/terms" },
  { name: "patient-verify", path: "/patient/verify" },
  { name: "patient-book", path: "/patient/book", patient: true },
  { name: "patient-here", path: "/patient/here", patient: true },
  { name: "patient-track", path: "/patient/track", patient: true },
  { name: "patient-visits", path: "/patient/visits", patient: true },
  { name: "staff-login", path: "/login" },
  { name: "reception", path: "/dashboard", role: "reception" },
  { name: "reception-appointments", path: "/dashboard/appointments", role: "reception" },
  { name: "reception-patients", path: "/dashboard/patients", role: "reception" },
  { name: "reception-arrivals", path: "/dashboard/arrivals", role: "reception" },
  { name: "reception-queue", path: "/dashboard/queue", role: "reception" },
  { name: "nurse", path: "/dashboard", role: "nurse" },
  { name: "nurse-queue", path: "/dashboard/assessment-queue", role: "nurse" },
  { name: "nurse-completed", path: "/dashboard/completed-assessments", role: "nurse" },
  { name: "doctor", path: "/dashboard", role: "doctor" },
  { name: "doctor-queue", path: "/dashboard/consultation-queue", role: "doctor" },
  { name: "doctor-history", path: "/dashboard/visit-history", role: "doctor" },
  { name: "admin", path: "/admin", role: "admin" },
  { name: "admin-staff", path: "/admin/staff", role: "admin" },
  { name: "admin-schedules", path: "/admin/schedules", role: "admin" },
  { name: "admin-capacity", path: "/admin/booking-settings", role: "admin" },
  { name: "admin-services", path: "/admin/services", role: "admin" },
  { name: "admin-rooms", path: "/admin/rooms", role: "admin" },
  { name: "admin-display", path: "/admin/display", role: "admin" },
  { name: "admin-audit", path: "/admin/audit", role: "admin" },
  { name: "admin-clinic-settings", path: "/admin/clinic-settings", role: "admin" },
  { name: "display-unpaired", path: "/queue" },
  { name: "display-pairing-management", path: "/queue?setup=1", role: "admin" },
  { name: "waiting-room", path: "/queue", role: "admin", tv: true },
];
// Path is filled in by seed() once the with-nurse visit exists.
const ASSESSMENT_SCREEN: Screen = { name: "nurse-assessment", path: "", role: "nurse" };
const REVIEW_SCREEN: Screen = { name: "nurse-assessment-read-only", path: "", role: "nurse" };
const CONSULTATION_SCREEN: Screen = { name: "doctor-consultation", path: "", role: "doctor" };
SCREENS.push(ASSESSMENT_SCREEN, REVIEW_SCREEN, CONSULTATION_SCREEN);

function pepper() {
  return process.env.EMAIL_CODE_PEPPER || process.env.CRON_SECRET || SERVICE || "careq-local-patient-pepper";
}

let patientToken = "";
const storage: Partial<Record<Role, Awaited<ReturnType<BrowserContext["storageState"]>>>> = {};

async function seed() {
  const db = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
  const { data: svc } = await db.from("clinic_services").select("id").eq("code", "GEN").single();
  const mk = async (first: string, last: string, email: string | null) => {
    const id = randomUUID();
    const { error } = await db.from("patients").insert({
      id,
      first_name: first,
      last_name: last,
      date_of_birth: "1985-04-12",
      sex: "X",
      email,
      phone_e164: email ? null : `+63917${id.replace(/-/g, "").slice(0, 7)}`,
    });
    if (error) throw error;
    return id;
  };
  const arrive = async (patientId: string) => {
    const { data, error } = await db.rpc("confirm_patient_arrival", {
      p_staff_id: STAFF.reception,
      p_patient_id: patientId,
      p_service_id: svc!.id,
      p_idempotency_key: `cf05-${patientId}`,
    });
    if (error) throw error;
    return (data as { out_ticket_id: string }[])[0].out_ticket_id;
  };
  const tag = randomUUID().slice(0, 6);
  const a = await mk("Lena", "Fictional", null);
  const b = await mk("Marco", "Fictional", null);
  const me = await mk("Ana", "Fictional", `ana.cf05.${tag}@careq.local`);
  const ta = await arrive(a);
  const tb = await arrive(b);
  await arrive(me);
  await db.rpc("transition_queue_ticket", {
    p_ticket_id: ta,
    p_expected_status: "waiting",
    p_next_status: "called",
    p_staff_id: STAFF.nurse,
  });
  await db.rpc("transition_queue_ticket", {
    p_ticket_id: ta,
    p_expected_status: "called",
    p_next_status: "with_nurse",
    p_staff_id: STAFF.nurse,
  });
  const { data: taRow } = await db.from("queue_tickets").select("visit_id").eq("id", ta).single();
  ASSESSMENT_SCREEN.path = `/dashboard/assessments/${taRow!.visit_id}`;
  for (const [from, to] of [["waiting", "called"], ["called", "with_nurse"]]) {
    const { error: transitionError } = await db.rpc("transition_queue_ticket", {
      p_ticket_id: tb,
      p_expected_status: from,
      p_next_status: to,
      p_staff_id: STAFF.nurse,
    });
    if (transitionError) throw transitionError;
  }
  const review = await db.from("queue_tickets").select("visit_id").eq("id", tb).single();
  if (review.error) throw review.error;
  const completed = await db.rpc("complete_nursing_assessment", {
    p_staff_id: STAFF.nurse,
    p_visit_id: review.data.visit_id,
    p_fields: {
      chief_complaint: "Headache since yesterday",
      bp_systolic_mmhg: 120,
      bp_diastolic_mmhg: 80,
      temperature_c: 37.2,
      allergies_status: "none_known",
    },
  });
  if (completed.error) throw completed.error;
  REVIEW_SCREEN.path = `/dashboard/assessments/${review.data.visit_id}`;
  CONSULTATION_SCREEN.path = REVIEW_SCREEN.path;
  patientToken = randomBytes(32).toString("base64url");
  const { error } = await db.from("patient_portal_sessions").insert({
    patient_id: me,
    token_hash: createHash("sha256").update(`${pepper()}:token:${patientToken}`).digest("hex"),
    expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
  });
  if (error) throw error;
}

async function login(browser: Browser, baseURL: string, role: Role) {
  const ctx = await browser.newContext({ baseURL });
  const email = {
    reception: "fictional.reception@careq.local",
    nurse: "fictional.nurse@careq.local",
    doctor: "fictional.doctor@careq.local",
    admin: "fictional.admin@careq.local",
  }[role];
  const res = await ctx.request.post("/api/auth/login", { data: { email, password: PASSWORD } });
  expect(res.status(), `login ${role}`).toBe(200);
  storage[role] = await ctx.storageState();
  await ctx.close();
}

async function open(browser: Browser, baseURL: string, screen: Screen, w: number, h: number) {
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width: w, height: h },
    storageState: screen.role ? storage[screen.role] : undefined,
    reducedMotion: "reduce",
  });
  if (screen.patient) {
    await ctx.addCookies([
      { name: "careq_patient_session", value: patientToken, url: baseURL, httpOnly: true },
    ]);
  }
  const page = await ctx.newPage();
  await page.goto(screen.path, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await expect(page.getByText(/Checking your place|Connecting…|Loading queue|^Loading…$/))
    .toHaveCount(0, { timeout: 20_000 })
    .catch(() => undefined);
  await expect(page.locator('[aria-busy="true"]'))
    .toHaveCount(0, { timeout: 20_000 })
    .catch(() => undefined);
  await page.waitForTimeout(300);
  return { ctx, page };
}

/**
 * html/body use overflow-x: clip, so scrollWidth can no longer reveal overflow. Measure
 * element edges instead, skipping content inside an intentional scroll/clip container.
 */
async function overflowX(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    let worst = 0;
    let culprit = "";
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      // Sonner's transparent toast list is wider than small viewports; its toasts are measured.
      if (el.matches("[data-sonner-toaster]")) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= vw + 1) continue;
      let contained = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) {
          contained = true;
          break;
        }
      }
      if (!contained && r.right - vw > worst) {
        worst = Math.round(r.right - vw);
        culprit = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`;
      }
    }
    return worst > 1 ? `+${worst}px ${culprit}` : "";
  });
}

async function axeAA(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return page.evaluate(async () => {
    const w = window as unknown as {
      axe: { run: (ctx: Document, o: object) => Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> };
    };
    const r = await w.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.map((v) => `${v.id} (${v.impact}) ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  });
}

test.describe.configure({ mode: "serial" });

test.describe("CF-05 rendered inspection", () => {
  test.skip(!LOCAL || !SERVICE || !PASSWORD, "Requires local careq_clean stack and staff fixtures");
  test.setTimeout(600_000);

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(180_000); // dev server compiles the login route cold after edits
    fs.mkdirSync(SHOTS, { recursive: true });
    await seed();
    for (const role of ["reception", "nurse", "doctor", "admin"] as const) {
      await login(browser, baseURL!, role);
    }
  });

  test("FA-05 rendered route inventory, representative captures and axe checks", async ({ browser, baseURL }) => {
    const findings: string[] = [];
    for (const screen of SCREENS) {
      const folder = path.join(SHOTS, screen.role ?? (screen.name.startsWith("display") ? "display" : "patient"), screen.name);
      fs.mkdirSync(folder, { recursive: true });
      const { ctx, page } = await open(browser, baseURL!, screen, 1440, 900);
      try {
        const original = new URL(screen.path, baseURL).pathname;
        if (new URL(page.url()).pathname !== original) findings.push(`${screen.name}: redirected to ${new URL(page.url()).pathname}`);
        for (const [width, height] of screen.tv ? [[1280, 720], ...ALL_VIEWPORTS] : ALL_VIEWPORTS.filter(([width]) => width !== 3840)) {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
          const overflow = await overflowX(page);
          if (overflow) findings.push(`${screen.name} ${width}×${height}: ${overflow}`);
          if (screen.tv && [1280, 1920, 3840].includes(width) && height !== 800) {
            const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
            if (scrollHeight > height) findings.push(`${screen.name} ${width}×${height}: scroll height ${scrollHeight}`);
          }
          if (width === 390 || width === 768 || width === 1440 || (screen.tv && [1280, 1920, 3840].includes(width))) {
            await page.screenshot({ path: path.join(folder, `${width}x${height}.png`), fullPage: !screen.tv });
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 });
        for (const violation of await axeAA(page)) findings.push(`${screen.name}: ${violation}`);
        if (screen.name === "nurse") {
          await page.setViewportSize({ width: 390, height: 844 });
          const toggle = page.getByRole("button", { name: "Open navigation" });
          await toggle.focus();
          await page.keyboard.press("Enter");
          await expect(page.getByRole("navigation", { name: "Nursing" })).toBeVisible();
          await page.screenshot({ path: path.join(folder, "drawer-390x844.png") });
          await page.keyboard.press("Escape");
          await expect(toggle).toBeFocused();
        }
        if (["admin-capacity", "admin-schedules", "nurse-assessment", "patient-book"].includes(screen.name)) {
          await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
          const overflow = await overflowX(page);
          if (overflow) findings.push(`${screen.name} at 200% text: ${overflow}`);
        }
      } finally {
        await ctx.close();
      }
    }
    fs.writeFileSync(path.join(SHOTS, "rendered-findings.json"), JSON.stringify(findings, null, 2));
    expect(findings).toEqual([]);
  });

  for (const screen of SCREENS) {
    test(`${screen.name}: screenshots and no horizontal overflow`, async ({ browser, baseURL }) => {
      const overflows: string[] = [];
      const viewports = screen.role === "nurse" ? [...SHOT_VIEWPORTS, [1920, 1080]] : SHOT_VIEWPORTS;
      const shotSet = new Set((screen.tv ? TV_VIEWPORTS : viewports).map(([w, h]) => `${w}x${h}`));
      for (const [w, h] of ALL_VIEWPORTS) {
        const { ctx, page } = await open(browser, baseURL!, screen, w, h);
        const over = await overflowX(page);
        if (over) overflows.push(`${w}x${h} ${over}`);
        if (shotSet.has(`${w}x${h}`)) {
          await page.screenshot({ path: path.join(SHOTS, `${screen.name}-${w}x${h}.png`), fullPage: !screen.tv });
          if (screen.name === "nurse") {
            const toggle = page.getByRole("button", { name: "Open navigation" });
            if (w < 768) await toggle.click();
            await expect(page.getByRole("navigation", { name: "Nursing" })).toBeVisible();
            await page.screenshot({ path: path.join(SHOTS, `staff-sidebar-${w}x${h}.png`) });
            if (w < 768) {
              await page.keyboard.press("Escape");
              await expect(toggle).toBeFocused();
            }
          }
        }
        await ctx.close();
      }
      expect.soft(overflows, `${screen.name} horizontal overflow`).toEqual([]);
    });
  }

  for (const screen of SCREENS) {
    test(`${screen.name}: landmarks, keyboard focus, 200% text, axe AA`, async ({ browser, baseURL }) => {
      const { ctx, page } = await open(browser, baseURL!, screen, 1280, 800);

      await expect(page.locator("main"), "one main landmark").toHaveCount(1);
      await expect(page.locator("h1"), "one h1").toHaveCount(1);

      // Tab through the first controls: each must show a visible focus indicator.
      const missing: string[] = [];
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Tab");
        const info = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const s = getComputedStyle(el);
          const ring = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2;
          const shadow = s.boxShadow !== "none";
          return { ok: ring || shadow, label: `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || el.id).trim().slice(0, 30)}"` };
        });
        if (!info) break;
        if (!info.ok) missing.push(info.label);
      }
      expect.soft(missing, `${screen.name} focus indicator`).toEqual([]);

      const axe = await axeAA(page);
      expect.soft(axe, `${screen.name} axe WCAG AA`).toEqual([]);

      // WCAG 1.4.4: text at 200% must not cause loss of content horizontally.
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await page.waitForTimeout(200);
      expect.soft(await overflowX(page), `${screen.name} overflow at 200% text`).toBe("");

      await ctx.close();
    });
  }

  test("skip link is the first stop and moves focus to main", async ({ browser, baseURL }) => {
    for (const screen of SCREENS.filter((s) => ["landing", "patient-verify", "reception"].includes(s.name))) {
      const { ctx, page } = await open(browser, baseURL!, screen, 390, 844);
      await page.keyboard.press("Tab");
      const skip = page.getByRole("link", { name: /skip to main content/i });
      await expect(skip, `${screen.name} skip link`).toBeFocused();
      await expect(skip).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();
      await ctx.close();
    }
  });
});
