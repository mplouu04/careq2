import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test, expect, type BrowserContext } from "@playwright/test";
import { displayFixtureDb, localDisplayFixtures } from "./display-fixtures";

test("clinic configuration and competing bookings reach open patient tabs", async ({ browser, baseURL }, info) => {
  test.skip(!localDisplayFixtures || process.env.CAREQ_FA06_JOURNEY !== "1", "Requires a disposable local CareQ stack.");
  const backgroundOnly = process.env.CAREQ_SYNC_BACKGROUND === "1";
  test.setTimeout(backgroundOnly ? 270_000 : 180_000);
  const db = displayFixtureDb();
  const admin = await browser.newContext({ baseURL });
  const reception = await browser.newContext({ baseURL });
  const portal = await browser.newContext({ baseURL });
  const other = await browser.newContext({ baseURL });
  for (const context of [admin, reception, portal, other]) context.setDefaultTimeout(12_000);
  const metrics: Record<string, number> = {};
  const schedules = "/api/admin/schedules";
  const patientHeaders = { "x-careq-patient": "1" };
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  const service = { code: `SYNC-${suffix}`, name: `Fictional synchronization ${suffix}`, defaultDurationMinutes: 30 };
  const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

  async function patientSession(context: BrowserContext) {
    const record = await db.from("patients").insert({
      first_name: "Fictional", last_name: `Synchronization ${randomUUID()}`, date_of_birth: "1980-05-15",
    }).select("id").single();
    if (record.error) throw record.error;
    const token = randomBytes(32).toString("base64url");
    const pepper = process.env.EMAIL_CODE_PEPPER || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const session = await db.from("patient_portal_sessions").insert({
      patient_id: record.data.id,
      token_hash: createHash("sha256").update(`${pepper}:token:${token}`).digest("hex"),
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    });
    if (session.error) throw session.error;
    await context.addCookies([{ name: "careq_patient_session", value: token, url: baseURL!, httpOnly: true }]);
    return record.data.id;
  }

  try {
    const login = await admin.request.post("/api/auth/login", {
      data: { email: "fictional.admin@careq.local", password: process.env.STAFF_LOCAL_PASSWORD },
    });
    expect(login.status()).toBe(200);
    const homepage = await portal.newPage();
    let homeRevisionRequests = 0;
    homepage.on("request", (request) => { if (request.url().endsWith("/api/clinic/revision")) homeRevisionRequests++; });
    const initialRevision = homepage.waitForResponse((response) => response.url().endsWith("/api/clinic/revision"));
    await homepage.goto("/");
    const section = homepage.getByRole("region", { name: "Clinic hours" });
    await expect(section).toBeVisible();
    await initialRevision;
    const read = await admin.request.get(`${schedules}?view=hours`);
    const { hours }: { hours: { weekday: number; day_name: string; is_closed: boolean; opens_local: string; closes_local: string }[] } = await read.json();
    const current = hours.find((entry) => !entry.is_closed);
    if (!current) throw new Error("Fictional hours required");
    const initial = { ...current, opens_local: current.opens_local.slice(0, 5), closes_local: current.closes_local.slice(0, 5) };
    const changed = { ...initial, opens_local: initial.opens_local === "06:30" ? "06:45" : "06:30" };
    const brandingUrl = "/api/admin/clinic-settings";
    const { branding }: { branding: { name: string; email: string | null; phone: string | null; address: string | null; logoPath: string | null } } =
      await (await admin.request.get(brandingUrl)).json();
    const revisedName = `Fictional clinic ${suffix}`;
    try {
      const result = await admin.request.post(schedules, { data: { hours: [changed] } });
      expect(result.ok()).toBe(true);
      expect((await admin.request.post(brandingUrl, { data: { ...branding, name: revisedName } })).ok()).toBe(true);
      const start = performance.now();
      await expect(section).toContainText(`6:${changed.opens_local.slice(3)} AM`, { timeout: 36_000 });
      await expect(homepage.getByRole("heading", { name: revisedName, exact: true })).toBeVisible();
      metrics.hoursBackgroundMs = Math.round(performance.now() - start);
      metrics.homeRevisionRequests = homeRevisionRequests;
    } finally {
      expect((await admin.request.post(schedules, { data: { hours: [initial] } })).ok()).toBe(true);
      expect((await admin.request.post(brandingUrl, { data: branding })).ok()).toBe(true);
    }

    const created = await admin.request.post("/api/admin/services", { data: service });
    expect(created.ok()).toBe(true);
    const { id: serviceId }: { id: string } = await created.json();
    const doctor = await db.from("staff_profiles").insert({
      first_name: "Fictional", last_name: `Synchronization ${suffix}`, role: "doctor", email: `sync-${suffix}@example.test`,
    }).select("id").single();
    if (doctor.error) throw doctor.error;
    const doctorId = doctor.data.id;
    const patientId = await patientSession(portal);
    await patientSession(other);
    const visit = await db.from("visits").insert({
      patient_id: patientId, service_id: serviceId, status: "completed", consulting_doctor_staff_id: doctorId,
    });
    expect(visit.error).toBeNull();
    const calendar = new Date(Date.now() + 5 * 86400_000);
    while (calendar.getUTCDay() !== current.weekday) calendar.setUTCDate(calendar.getUTCDate() + 1);
    const date = calendar.toISOString().slice(0, 10);
    const starts = `${date}T${initial.opens_local}`;
    const ends = `${date}T${initial.closes_local}`;
    expect((await admin.request.patch(schedules, { data: { action: "slot_add", serviceId, starts, capacity: 2 } })).ok()).toBe(true);
    const availability = `/api/appointments/availability?date=${date}&serviceCode=${service.code}`;
    const { slots }: { slots: { id: string }[] } = await (await portal.request.get(availability)).json();
    expect(slots).toHaveLength(1);
    const slot = slots[0];
    const deskLogin = await reception.request.post("/api/auth/login", {
      data: { email: "fictional.reception@careq.local", password: process.env.STAFF_LOCAL_PASSWORD },
    });
    expect(deskLogin.status()).toBe(200);
    const deskPage = await reception.newPage();
    await deskPage.goto("/dashboard/appointments");
    await deskPage.getByRole("button", { name: "New appointment" }).click();
    const deskService = deskPage.getByRole("combobox", { name: /^Service\b/ });
    await deskService.selectOption(serviceId);
    await deskPage.getByRole("group", { name: "Date" }).getByRole("button").first().click();
    const deskTimes = deskPage.getByRole("group", { name: "Time" }).getByRole("button");
    await expect(deskTimes).toHaveCount(1);
    const page = await portal.newPage();
    let availabilityReads = 0;
    page.on("request", (request) => { if (request.url().includes("/api/appointments/availability?")) availabilityReads++; });
    await page.goto(`/patient/book?service=${serviceId}&date=${date}`);
    const time = page.getByRole("group", { name: "Time" }).getByRole("button").first();
    await expect(time).toBeEnabled();
    const preference = page.getByRole("checkbox", { name: /prefer the same doctor/i });
    await preference.check();
    await expect(time).toContainText("Previous doctor unavailable");
    const focus = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const workingWindow = { action: "availability_add", doctorId,
      from: date, through: date, opens: initial.opens_local, closes: initial.closes_local, weekdays: [weekday(date)],
    };
    if (backgroundOnly) {
      for (const tab of [page, deskPage]) {
        await tab.evaluate(() => {
          if (document.hidden) throw new Error("Expected a visible page for background polling.");
          document.documentElement.dataset.visibilityChanges = "0";
          document.addEventListener("visibilitychange", () => {
            document.documentElement.dataset.visibilityChanges =
              String(Number(document.documentElement.dataset.visibilityChanges) + 1);
          });
        });
      }
      const apply = async (data: Record<string, unknown>) => {
        const response = await admin.request.patch(schedules, { data });
        expect(response.ok()).toBe(true);
        return performance.now();
      };
      const bookOther = async () => {
        const response = await other.request.post("/api/appointments", {
          headers: patientHeaders,
          data: { action: "book", serviceId, slotId: slot.id, idempotencyKey: randomUUID() },
        });
        expect(response.ok()).toBe(true);
        return performance.now();
      };
      let started = await apply(workingWindow);
      await expect(time).toBeEnabled({ timeout: 21_000 });
      metrics.windowBackgroundMs = Math.round(performance.now() - started);
      await time.click();
      started = await apply({ action: "leave_add", doctorId, starts, ends });
      await expect(time).toContainText("Previous doctor unavailable", { timeout: 21_000 });
      metrics.leaveBackgroundMs = Math.round(performance.now() - started);
      await expect(preference).toBeChecked();
      await expect(page.getByRole("group", { name: "Date" }).getByRole("button", { pressed: true })).toBeVisible();
      await expect(page.getByText("That time is no longer available. Pick another.")).toBeVisible();
      await preference.uncheck();
      await time.click();

      await bookOther();
      started = await apply({ action: "slot_capacity", id: slot.id, capacity: 1 });
      await expect(time).toHaveCount(0, { timeout: 21_000 });
      metrics.capacityBackgroundMs = Math.round(performance.now() - started);
      await expect(deskTimes).toHaveCount(0, { timeout: 21_000 });
      metrics.deskCapacityBackgroundMs = Math.round(performance.now() - started);
      await apply({ action: "slot_capacity", id: slot.id, capacity: 2 });
      await expect(time).toBeEnabled({ timeout: 21_000 });
      await expect(deskTimes).toHaveCount(1, { timeout: 21_000 });
      await time.click();
      await patientSession(other);
      started = await bookOther();
      await expect(time).toHaveCount(0, { timeout: 21_000 });
      metrics.finalSlotBackgroundMs = Math.round(performance.now() - started);
      await expect(deskTimes).toHaveCount(0, { timeout: 21_000 });
      metrics.deskFinalSlotBackgroundMs = Math.round(performance.now() - started);

      const setActive = async (isActive: boolean) => {
        const result = await admin.request.post("/api/admin/services", { data: { ...service, id: serviceId, isActive } });
        expect(result.ok()).toBe(true);
        return performance.now();
      };
      const catalog = page.getByRole("combobox", { name: "Service" });
      const option = catalog.getByRole("option", { name: service.name });
      started = await setActive(false);
      await expect(option).toHaveCount(0, { timeout: 46_000 });
      metrics.serviceDeactivationBackgroundMs = Math.round(performance.now() - started);
      started = await setActive(true);
      await expect(option).toHaveCount(1, { timeout: 46_000 });
      metrics.serviceActivationBackgroundMs = Math.round(performance.now() - started);
      for (const tab of [page, deskPage]) {
        await expect(tab.locator("html")).toHaveAttribute("data-visibility-changes", "0");
      }
      metrics.bookingAvailabilityRequests = availabilityReads;
      console.log("Continuous synchronization measurements", JSON.stringify(metrics));
      await info.attach("continuous-synchronization", { body: JSON.stringify(metrics, null, 2), contentType: "application/json" });
      return;
    }
    expect((await admin.request.patch(schedules, { data: workingWindow })).ok()).toBe(true);
    const duplicate = await admin.request.patch(schedules, { data: workingWindow });
    expect(duplicate.status()).toBe(409);
    const adminPage = await admin.newPage();
    await adminPage.goto("/admin/schedules");
    const filters = adminPage.getByRole("form", { name: "Filter doctor schedules" });
    await filters.getByLabel("Filter by doctor").selectOption(doctorId);
    await filters.getByLabel("Filter by date").fill(date);
    await filters.getByRole("button", { name: "Apply filters" }).click();
    const scheduleTable = adminPage.getByRole("table", { name: "Doctor schedules" });
    await expect(scheduleTable.getByRole("row")).toHaveCount(2);
    await expect(scheduleTable.getByRole("rowheader")).toContainText(suffix);
    await adminPage.close();
    let start = performance.now();
    await focus();
    await expect(time).toBeEnabled();
    metrics.workingWindowOnReturnMs = Math.round(performance.now() - start);
    await time.click();
    const countAfterSelection = availabilityReads;
    await page.waitForTimeout(250);
    expect(availabilityReads).toBe(countAfterSelection);

    expect((await admin.request.patch(schedules, { data: { action: "leave_add", doctorId, starts, ends } })).ok()).toBe(true);
    await focus();
    await expect(time).toContainText("Previous doctor unavailable");
    await expect(preference).toBeChecked();
    await expect(page.getByText("That time is no longer available. Pick another.")).toBeVisible();
    await preference.uncheck();
    await time.click();
    const queueCount = availabilityReads;
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect((await admin.request.patch(schedules, { data: { action: "slot_capacity", id: slot.id, capacity: 1 } })).ok()).toBe(true);
    const capacity = await db.from("clinic_capacity_slots").select("capacity_total").eq("id", slot.id).single();
    expect(capacity.data?.capacity_total).toBe(1);
    await page.waitForTimeout(16_000);
    expect(availabilityReads).toBe(queueCount);
    metrics.hiddenAvailabilityRequests = availabilityReads - queueCount;
    const booked = await other.request.post("/api/appointments", {
      headers: patientHeaders,
      data: { action: "book", serviceId, slotId: slot.id, idempotencyKey: randomUUID() },
    });
    expect(booked.ok()).toBe(true);
    await deskPage.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(deskTimes).toHaveCount(0);
    await expect(deskPage.getByText("No open dates for this service.")).toBeVisible();
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    start = performance.now();
    await expect(page.getByText("No times left on this day. Pick another date.")).toBeVisible();
    metrics.finalSlotOnReturnMs = Math.round(performance.now() - start);
    await expect(page.getByRole("button", { name: "Reserve this time" })).toBeDisabled();
    await portal.setOffline(true);
    await focus();
    const reconnecting = page.getByText("Availability could not be refreshed. Reconnecting…");
    await expect(reconnecting).toBeVisible();
    start = performance.now();
    await portal.setOffline(false);
    await expect(reconnecting).toHaveCount(0);
    metrics.networkRecoveryMs = Math.round(performance.now() - start);
    expect((await admin.request.post("/api/admin/services", { data: { ...service, id: serviceId, isActive: false } })).ok()).toBe(true);
    await focus();
    await expect(page.getByRole("combobox", { name: "Service" })).toHaveValue("");
    await page.goto("/");
    const catalogReturn = page.waitForResponse((response) => response.url().endsWith("/api/appointments/availability?services=1"));
    await page.goBack();
    await catalogReturn;
    await expect(page.getByRole("combobox", { name: "Service" }).getByRole("option", { name: service.name })).toHaveCount(0);
    metrics.bookingAvailabilityRequests = availabilityReads;
    await info.attach("synchronization-measurements", { body: JSON.stringify(metrics, null, 2), contentType: "application/json" });
    console.log("Synchronization measurements", JSON.stringify(metrics));
  } finally {
    await Promise.all([admin.close(), reception.close(), portal.close(), other.close()]);
  }
});
