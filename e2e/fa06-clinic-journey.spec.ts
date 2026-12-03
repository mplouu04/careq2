import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { displayFixtureDb, localDisplayFixtures, pairFixture } from "./display-fixtures";

const active = localDisplayFixtures && process.env.CAREQ_FA06_JOURNEY === "1" && Boolean(process.env.STAFF_LOCAL_PASSWORD);
const adminSchedules = "/api/admin/schedules";

async function signIn(context: BrowserContext, role: "admin" | "reception" | "nurse" | "doctor") {
  let status = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await context.request.post("/api/auth/login", { data: {
      email: `fictional.${role}@careq.local`, password: process.env.STAFF_LOCAL_PASSWORD,
    } });
    status = response.status();
    if (status !== 429) break;
    if (attempt < 5) await delay(12_000);
  }
  expect(status, `${role} sign-in`).toBe(200);
}

async function verifyEmail(page: Page, email: string) {
  await page.goto("/patient/verify");
  await page.locator("#patientEmail").fill(email);
  await page.getByRole("button", { name: /send code/i }).click();
  await expect(page.locator("#patientCode")).toBeVisible();
  const inbox = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  let code: string | undefined;
  await expect.poll(async () => {
    const list = await fetch(`${inbox}/api/v1/search?query=to:${encodeURIComponent(email)}`);
    const messages: { messages?: { ID: string }[] } = await list.json();
    const id = messages.messages?.[0]?.ID;
    if (!id) return false;
    const delivery = await fetch(`${inbox}/api/v1/message/${id}`);
    const message: { Text?: string } = await delivery.json();
    code = message.Text?.match(/\b\d{6}\b/)?.[0];
    return Boolean(code);
  }).toBe(true);
  if (!code) throw new Error("Mailpit did not deliver the verification code.");
  await page.locator("#patientCode").fill(code);
  await page.getByRole("button", { name: /verify code/i }).click();
}

async function progress(context: BrowserContext, data: { ticketId: string; expectedStatus: string; nextStatus: string; roomId?: string }) {
  return context.request.post("/api/queue/transition", { data });
}

test("FA-06.1 cancellation preserves booked arrivals and removes cancelled walk-ins from live queues", async ({ browser, baseURL }) => {
  test.skip(!active, "Set CAREQ_FA06_JOURNEY=1 only against a disposable local stack.");
  test.setTimeout(120_000);
  const db = displayFixtureDb();
  const desk = await browser.newContext({ baseURL });
  const patient = await browser.newContext({ baseURL });
  const display = await browser.newContext({ baseURL });
  try {
    await signIn(desk, "reception");
    const record = await db.from("patients").insert({
      first_name: "Fictional", last_name: `Cancellation ${randomUUID().slice(0, 8)}`, date_of_birth: "1990-01-01",
    }).select("id").single();
    if (record.error) throw record.error;
    const patientId = record.data.id;
    const service = await db.from("clinic_services").select("id").eq("code", "GEN").single();
    if (service.error) throw service.error;
    const serviceId = service.data.id;
    const start = Date.now() + 3 * 86400_000 + Math.floor(Math.random() * 3600_000);
    const slot = await db.from("clinic_capacity_slots").insert({ service_id: serviceId, capacity_total: 2, capacity_reserved: 1,
      slot_starts_at: new Date(start).toISOString(), slot_ends_at: new Date(start + 1800_000).toISOString(),
    }).select("id").single();
    if (slot.error) throw slot.error;
    const slotId = slot.data.id;
    const createAppointment = () => db.from("appointments").insert({
      patient_id: patientId, service_id: serviceId, capacity_slot_id: slotId, status: "confirmed",
    }).select("id").single();
    const before = await createAppointment();
    if (before.error) throw before.error;
    const installPatientFixture = async (id: string) => {
      const token = randomBytes(32).toString("base64url");
      const pepper = process.env.EMAIL_CODE_PEPPER || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
      const session = await db.from("patient_portal_sessions").insert({
        patient_id: id, expires_at: new Date(Date.now() + 3600_000).toISOString(),
        token_hash: createHash("sha256").update(`${pepper}:token:${token}`).digest("hex"),
      });
      expect(session.error).toBeNull();
      await patient.addCookies([{ name: "careq_patient_session", value: token, url: baseURL!, httpOnly: true }]);
    };
    await installPatientFixture(patientId);
    const cancel = () => patient.request.post("/api/appointments", {
      headers: { "x-careq-patient": "1" }, data: { action: "cancel", appointmentId: before.data.id },
    });
    expect((await cancel()).status()).toBe(200);
    expect((await cancel()).status()).toBe(200);
    const page = await patient.newPage();
    await page.goto("/patient/visits");
    await expect(page.getByRole("heading", { name: "Cancelled or missed" })).toBeVisible();
    const refill = await db.from("clinic_capacity_slots").update({ capacity_reserved: 1 }).eq("id", slot.data.id);
    expect(refill.error).toBeNull();
    const after = await createAppointment();
    if (after.error) throw after.error;
    const arrived = await desk.request.post("/api/visits/arrival", {
      data: { action: "confirm", patientId, appointmentId: after.data.id },
    });
    expect(arrived.status()).toBe(200);
    const booked: { ticketId: string } = await arrived.json();
    const blocked = await progress(desk, { ticketId: booked.ticketId, expectedStatus: "waiting", nextStatus: "cancelled" });
    expect(blocked.status()).toBe(409);
    const bookedRow = await db.from("appointments").select("status").eq("id", after.data.id).single();
    expect(bookedRow.data?.status).toBe("arrived");
    const capacity = await db.from("clinic_capacity_slots").select("capacity_reserved").eq("id", slot.data.id).single();
    expect(capacity.data?.capacity_reserved).toBe(1);

    // The booked visit remains in the queue. Use another patient for the walk-in.
    const walkin = await db.from("patients").insert({
      first_name: "Fictional", last_name: `Walk-in ${randomUUID().slice(0, 8)}`, date_of_birth: "1990-02-01",
    }).select("id").single();
    if (walkin.error) throw walkin.error;
    await installPatientFixture(walkin.data.id);
    const queued = await desk.request.post("/api/visits/arrival", {
      data: { action: "confirm", patientId: walkin.data.id, serviceId },
    });
    expect(queued.status()).toBe(200);
    const { ticketId, ticketCode }: { ticketId: string; ticketCode: string } = await queued.json();
    expect((await progress(desk, { ticketId, expectedStatus: "waiting", nextStatus: "called" })).status()).toBe(200);
    const board = await display.newPage();
    await pairFixture(board, baseURL!);
    const displayTicket = async () => board.evaluate(async (code) => {
      const response = await fetch("/api/queue/public");
      if (!response.ok) throw new Error(`Display status ${response.status}`);
      const data: { called: { ticketCode: string }[] } = await response.json();
      return data.called.some((ticket) => ticket.ticketCode === code);
    }, ticketCode);
    await board.goto("/queue");
    await expect.poll(displayTicket).toBe(true);
    const receptionistQueue = async () => {
      const response = await desk.request.get("/api/queue/staff");
      expect(response.status()).toBe(200);
      const data: { tickets: { ticketId: string }[] } = await response.json();
      return data.tickets.some((ticket) => ticket.ticketId === ticketId);
    };
    expect(await receptionistQueue()).toBe(true);
    await page.goto("/patient/track");
    await expect(page.getByText(ticketCode, { exact: true }).first()).toBeVisible();
    const cancellation = { ticketId, expectedStatus: "called", nextStatus: "cancelled" };
    expect((await progress(desk, cancellation)).status()).toBe(200);
    expect((await progress(desk, cancellation)).status()).toBe(200);
    await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible({ timeout: 12_000 });
    expect(await receptionistQueue()).toBe(false);
    expect(await displayTicket()).toBe(false);
  } finally {
    await Promise.all([desk.close(), patient.close(), display.close()]);
  }
});

async function sampleResponses(
  evidencePath: string,
  routes: { label: string; context: BrowserContext; url: string; page?: Page }[],
) {
  const measurements = [];
  for (const { label, context, url, page } of routes) {
    const times: number[] = [];
    const statusCounts: Record<number, number> = {};
    let responseBytes = 0;
    for (let sample = 0; sample < 10; sample++) {
      const start = performance.now();
      const read = page ? await page.evaluate(async (destination) => {
        const response = await fetch(destination, { cache: "no-store" });
        return { status: response.status, bytes: (await response.arrayBuffer()).byteLength };
      }, url) : await (async () => {
        const response = await context.request.get(url);
        try {
          return { status: response.status(), bytes: (await response.body()).length };
        } finally {
          await response.dispose();
        }
      })();
      const { status } = read;
      statusCounts[status] = (statusCounts[status] ?? 0) + 1;
      if (status >= 200 && status < 300) {
        responseBytes += read.bytes;
        times.push(performance.now() - start);
      }
    }
    times.sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    measurements.push({ label, statusCounts, samples: times.length,
      medianMs: times.length ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2 : null,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1] ?? null,
      averageResponseBytes: times.length ? Math.round(responseBytes / times.length) : null });
  }
  await writeFile(path.join(evidencePath, "http-measurements.json"), JSON.stringify(measurements, null, 2));
}

test("FA-06 verified patient, appointment, reception, assessment, consultation, and follow-up share one visit", async ({ browser, baseURL }) => {
  test.skip(!active, "Set CAREQ_FA06_JOURNEY=1 only against a disposable local stack.");
  test.setTimeout(120_000);
  const db = displayFixtureDb();
  const contexts: BrowserContext[] = [];
  async function context(role?: "admin" | "reception" | "nurse" | "doctor") {
    const ctx = await browser.newContext({ baseURL });
    ctx.setDefaultTimeout(15_000);
    contexts.push(ctx);
    if (role) await signIn(ctx, role);
    return ctx;
  }
  const code = randomUUID().slice(0, 8).toUpperCase();
  const email = `fa06.${code.toLowerCase()}@example.test`;
  const serviceName = `Fictional consultation ${code}`;
  const roomName = `Fictional assessment room ${code}`;
  const patientHeaders = { "x-careq-patient": "1" };
  try {
    const admin = await context("admin");
    const service = await admin.request.post("/api/admin/services", { data: {
      code: `FA06-${code}`, name: serviceName, defaultDurationMinutes: 30, requiresDoctor: true,
    } });
    expect(service.ok()).toBe(true);
    const { id: serviceId }: { id: string } = await service.json();
    const room = await admin.request.post("/api/admin/rooms", { data: { roomCode: `FA06-${code}`, displayName: roomName } });
    expect(room.ok()).toBe(true);
    const { id: roomId }: { id: string } = await room.json();
    const schedules = await admin.request.get(adminSchedules);
    expect(schedules.ok()).toBe(true);
    const settings: { hours: { weekday: number; is_closed: boolean; opens_local: string; closes_local: string }[];
      doctors: { id: string }[] } = await schedules.json();
    const consultingDoctor = await db.from("staff_profiles").select("id")
      .eq("email", "fictional.doctor@careq.local").single();
    const doctorId = consultingDoctor.data?.id;
    if (!doctorId || !settings.doctors.some((doctor) => doctor.id === doctorId)) {
      throw new Error("The disposable seed requires the active doctor used for this consultation.");
    }
    const calendar = new Date(Date.now() + 4 * 86400_000);
    const firstDay = new Date(`${calendar.toISOString().slice(0, 10)}T00:00:00+08:00`);
    const existingWindows = await db.from("doctor_availability").select("starts_at")
      .eq("doctor_staff_id", doctorId).eq("is_active", true).gt("ends_at", firstDay.toISOString());
    if (existingWindows.error) throw existingWindows.error;
    const scheduledDays = new Set(existingWindows.data.map(({ starts_at }) =>
      new Date(Date.parse(starts_at) + 8 * 3600_000).toISOString().slice(0, 10)));
    const openOn = () => settings.hours.find((hour) => !hour.is_closed && hour.weekday === calendar.getUTCDay());
    let clock = openOn();
    for (let checked = 0; checked < 20 && (!clock || scheduledDays.has(calendar.toISOString().slice(0, 10))); checked++) {
      calendar.setUTCDate(calendar.getUTCDate() + 1);
      clock = openOn();
    }
    if (!clock) throw new Error("The disposable seed requires configured clinic hours.");
    const date = calendar.toISOString().slice(0, 10);
    expect((await admin.request.post(adminSchedules, { data: { hours: [{
      ...clock, opens_local: clock.opens_local.slice(0, 5), closes_local: clock.closes_local.slice(0, 5),
    }] } })).ok()).toBe(true);
    const start = clock.opens_local.slice(0, 5);
    expect((await admin.request.patch(adminSchedules, { data: { action: "availability_add", doctorId,
      from: date, through: date, opens: start, closes: clock.closes_local.slice(0, 5), weekdays: [clock.weekday],
    } })).ok()).toBe(true);
    expect((await admin.request.patch(adminSchedules, { data: { action: "slot_add", serviceId, starts: `${date}T${start}`, capacity: 3 } })).ok()).toBe(true);

    const patient = await context();
    const page = await patient.newPage();
    const availability = await patient.request.get(`/api/appointments/availability?date=${date}&serviceCode=FA06-${code}`);
    expect(availability.ok()).toBe(true);
    const { slots }: { slots: { id: string; remaining: number }[] } = await availability.json();
    const slot = slots[0];
    expect(slot?.remaining).toBe(3);
    await page.goto(`/patient/book?service=${serviceId}&date=${date}`);
    await expect(page.getByRole("button", { name: /available/i }).first()).toBeVisible();
    await verifyEmail(page, email);
    await page.getByLabel(/^first name/i).fill("Fictional");
    await page.getByLabel(/^last name/i).fill(`Journey ${code}`);
    await page.getByLabel(/date of birth/i).fill("1990-01-02");
    await page.getByRole("button", { name: /create profile/i }).click();
    await expect(page.getByRole("link", { name: /^continue$/i })).toBeVisible();
    const bookingPath = `/patient/book?service=${serviceId}&date=${date}&slot=${slot.id}`;
    await page.goto(bookingPath);
    const bookingResponse = page.waitForResponse((response) => response.url().endsWith("/api/appointments") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Reserve this time" }).click();
    const booking = await bookingResponse;
    expect(booking.ok()).toBe(true);
    const { appointmentId }: { appointmentId: string } = await booking.json();
    await expect(page.getByText("Appointment booked", { exact: true })).toBeVisible();
    const appointment = await db.from("appointments").select("id,patient_id,status,capacity_slot_id").eq("id", appointmentId).single();
    expect(appointment.error).toBeNull();
    expect(appointment.data).toMatchObject({ status: "confirmed", capacity_slot_id: slot.id });
    const patientId = appointment.data?.patient_id;
    if (!patientId) throw new Error("The booked appointment has no patient.");
    const reservation = await db.from("clinic_capacity_slots").select("capacity_reserved").eq("id", slot.id).single();
    expect(reservation.data?.capacity_reserved).toBe(1);
    await page.goto("/patient/visits");
    await expect(page.getByRole("listitem").filter({ hasText: serviceName })).toContainText("Upcoming");
    const signal = await patient.request.post("/api/visits/arrival", { headers: patientHeaders, data: { action: "signal", appointmentId } });
    expect(signal.ok()).toBe(true);
    expect(await signal.json()).toMatchObject({ createsVisit: false, createsTicket: false });
    const preArrival = await db.from("visits").select("id", { count: "exact", head: true }).eq("patient_id", patientId);
    expect(preArrival.count).toBe(0);

    const desk = await context("reception");
    const reception = await desk.newPage();
    // Advance the browser's same-day appointment filter to the booked clinic day.
    await reception.clock.setFixedTime(new Date(`${date}T${start}:00+08:00`));
    await reception.goto("/dashboard/arrivals");
    await reception.getByRole("button", { name: new RegExp(`Journey ${code}`, "i") }).click();
    const arrival = reception.waitForResponse((response) => response.url().endsWith("/api/visits/arrival") && response.request().method() === "POST");
    await reception.getByRole("button", { name: "Confirm arrival and issue ticket" }).click();
    const confirmed = await arrival;
    expect(confirmed.ok()).toBe(true);
    const { ticketId, ticketCode, visitId }: { ticketId: string; ticketCode: string; visitId: string } = await confirmed.json();
    const tracker = await patient.newPage();
    await tracker.goto("/patient/track");
    await expect(tracker.getByText(ticketCode, { exact: true }).first()).toBeVisible();

    const setup = await admin.newPage();
    await setup.goto("/queue?setup=1");
    await setup.getByRole("button", { name: "Generate pairing code" }).click();
    const pairing = setup.locator("main [role=status]");
    await expect(pairing).toHaveText(/^[A-Za-z0-9_-]{43}$/);
    const displayContext = await context();
    const display = await displayContext.newPage();
    await display.goto("/queue");
    await display.getByLabel("Pairing code").fill(await pairing.innerText());
    await display.getByRole("button", { name: "Pair screen" }).click();
    await expect(display.getByRole("heading", { name: "Now serving" })).toBeVisible();
    const nurse = await context("nurse");
    const call = await nurse.request.post("/api/queue/staff", { data: { action: "call_next", serviceId, roomId } });
    expect(call.ok()).toBe(true);
    const calledAt = performance.now();
    await Promise.all([
      expect(display.getByRole("region", { name: "Latest call" })).toContainText(ticketCode, { timeout: 12_000 }),
      expect(tracker.getByText("Please come forward", { exact: true }).first()).toBeVisible({ timeout: 12_000 }),
    ]);
    await expect(display.getByRole("region", { name: "Latest call" })).toContainText(roomName);
    const revisedRoom = `Fictional updated assessment room ${code}`;
    const renamed = await admin.request.post("/api/admin/rooms", {
      data: { id: roomId, roomCode: `FA06-${code}`, displayName: revisedRoom },
    });
    expect(renamed.ok()).toBe(true);
    const roomChangedAt = performance.now();
    await Promise.all([
      expect(display.getByRole("region", { name: "Latest call" })).toContainText(revisedRoom, { timeout: 12_000 }),
      expect(tracker.getByText(revisedRoom, { exact: true }).first()).toBeVisible({ timeout: 12_000 }),
    ]);
    console.log("Live destination update", JSON.stringify({ bothSurfacesMs: Math.round(performance.now() - roomChangedAt) }));
    const pollEvidence = JSON.stringify({ bothSurfacesObservedWithinMs: Math.round(performance.now() - calledAt) });
    await test.info().attach("call-poll-observation", {
      body: pollEvidence,
      contentType: "application/json",
    });
    if (process.env.CAREQ_FA06_EVIDENCE) {
      await mkdir(process.env.CAREQ_FA06_EVIDENCE, { recursive: true });
      await writeFile(path.join(process.env.CAREQ_FA06_EVIDENCE, "call-poll-observation.json"), pollEvidence);
    }
    expect((await progress(nurse, { ticketId, expectedStatus: "called", nextStatus: "with_nurse" })).ok()).toBe(true);
    const nursePage = await nurse.newPage();
    await nursePage.goto(`/dashboard/assessments/${visitId}`);
    await nursePage.getByLabel(/chief complaint/i).fill("Fictional symptom for workflow validation");
    await nursePage.getByLabel("Temperature", { exact: true }).fill("37.2");
    await nursePage.getByLabel("No known allergies", { exact: true }).check();
    await nursePage.getByLabel("Nursing observations").fill("Fictional workflow observation");
    await nursePage.getByRole("button", { name: /save draft/i }).click();
    await expect(nursePage.getByText(/draft saved/i)).toBeVisible();
    await nursePage.reload();
    await expect(nursePage.getByLabel(/chief complaint/i)).toHaveValue("Fictional symptom for workflow validation");
    await expect(nursePage.getByLabel("Temperature", { exact: true })).toHaveValue("37.2");
    await nursePage.getByRole("button", { name: /^complete assessment$/i }).click();
    await nursePage.getByRole("button", { name: "Confirm and send to doctor" }).click();
    await expect(nursePage.getByText(/patient is waiting for the doctor/i)).toBeVisible();
    expect((await progress(nurse, { ticketId, expectedStatus: "ready_for_doctor", nextStatus: "completed" })).status()).toBe(403);
    const doctor = await context("doctor");
    const doctorPage = await doctor.newPage();
    await doctorPage.goto(`/dashboard/assessments/${visitId}`);
    await expect(doctorPage.getByText("Fictional symptom for workflow validation")).toBeVisible();
    await doctorPage.getByRole("button", { name: "Start consultation", exact: true }).click();
    await doctorPage.getByRole("button", { name: "Complete visit", exact: true }).click();
    await doctorPage.getByRole("button", { name: "Confirm completion", exact: true }).click();
    await expect(doctorPage.getByRole("region", { name: "Patient", exact: true })).toContainText("Completed");
    const visit = await db.from("visits").select("status,patient_id,appointment_id,consulting_doctor_staff_id").eq("id", visitId).single();
    expect(visit.data).toEqual({ status: "completed", patient_id: patientId, appointment_id: appointmentId, consulting_doctor_staff_id: doctorId });
    const terminal = await db.from("appointments").select("status").eq("id", appointmentId).single();
    expect(terminal.data?.status).toBe("completed");
    const tickets = await db.from("queue_tickets").select("id,ticket_code,status").eq("visit_id", visitId);
    expect(tickets.data).toEqual([{ id: ticketId, ticket_code: ticketCode, status: "completed" }]);
    await expect(tracker.getByText("Visit complete", { exact: true }).first()).toBeVisible({ timeout: 12_000 });
    const history = await patient.request.get("/api/visits/history");
    expect(await history.json()).toMatchObject({ previousConsultingDoctorId: doctorId, visits: [{ id: visitId }] });
    await page.goto(bookingPath);
    await page.getByRole("checkbox", { name: /prefer the same doctor/i }).check();
    await page.getByRole("button", { name: "Reserve this time" }).click();
    await expect(page.getByText("Appointment booked", { exact: true })).toBeVisible();
    const followUp = await db.from("appointments").select("preferred_doctor_staff_id")
      .eq("patient_id", patientId).neq("id", appointmentId).single();
    expect(followUp.data?.preferred_doctor_staff_id).toBe(doctorId);

    if (process.env.CAREQ_FA06_EVIDENCE) {
      await sampleResponses(process.env.CAREQ_FA06_EVIDENCE, [
        { label: "patient homepage", context: patient, url: "/" },
        { label: "appointment availability", context: patient, url: `/api/appointments/availability?date=${date}&serviceCode=FA06-${code}` },
        { label: "reception queue", context: desk, url: "/api/queue/staff" },
        { label: "nurse assessment", context: nurse, url: `/api/visits/${visitId}/assessment` },
        { label: "doctor consultation", context: doctor, url: `/dashboard/assessments/${visitId}` },
        { label: "patient tracker", context: patient, url: "/api/patient/track" },
        { label: "waiting-room board", context: displayContext, url: "/api/queue/public", page: display },
        { label: "admin inventory", context: admin, url: adminSchedules },
        { label: "patient visit history", context: patient, url: "/api/visits/history" },
      ]);
    }

    const expired = await db.from("patient_portal_sessions").update({
      created_at: new Date(Date.now() - 120_000).toISOString(),
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    }).eq("patient_id", patientId);
    expect(expired.error).toBeNull();
    expect((await patient.request.get("/api/patient/session")).status()).toBe(401);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/patient/visits");
    await expect(page.getByRole("link", { name: /verify/i })).toBeVisible();
    if (process.env.CAREQ_FA06_EVIDENCE) {
      await page.screenshot({ path: path.join(process.env.CAREQ_FA06_EVIDENCE, "patient-expired-session-390x844.png"), fullPage: true });
    }
  } finally {
    await Promise.all(contexts.map((ctx) => ctx.close()));
  }
});

test("FA-06 inventory pages expose future records beyond the first 20", async ({ page }) => {
  test.skip(!active, "Set CAREQ_FA06_JOURNEY=1 only against a disposable local stack.");
  page.setDefaultTimeout(15_000);
  test.setTimeout(90_000);
  await signIn(page.context(), "admin");
  const db = displayFixtureDb();
  const code = randomUUID().slice(0, 8).toUpperCase();
  const name = `Fictional pagination service ${code}`;
  const service = await db.from("clinic_services").insert({
    code: `PAGE-${code}`, name, default_duration_minutes: 30,
  }).select("id").single();
  if (service.error) throw service.error;
  const startsAt = (day: number) => new Date(Date.now() + day * 86400_000).toISOString();
  const inserted = await db.from("clinic_capacity_slots").insert(Array.from({ length: 24 }, (_, index) => ({
    service_id: service.data.id, slot_starts_at: startsAt(index + 10),
    slot_ends_at: new Date(Date.parse(startsAt(index + 10)) + 1800_000).toISOString(), capacity_total: 2,
  })));
  if (inserted.error) throw inserted.error;
  await page.goto("/admin/booking-settings");
  const inventory = page.getByRole("region", { name: "Appointment capacity" });
  const nav = inventory.getByRole("navigation", { name: "Capacity slot pages" });
  const slots = inventory.getByRole("listitem");
  await expect(slots).toHaveCount(20);
  await expect(nav.getByRole("button", { name: "Previous" })).toBeDisabled();
  const first = await slots.first().innerText();
  await nav.getByRole("button", { name: "Next" }).click();
  await expect(nav.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(slots.first()).not.toHaveText(first, { useInnerText: true });
  const fixtureEntry = inventory.getByText(name, { exact: true }).first();
  const next = nav.getByRole("button", { name: "Next" });
  let currentPage = 2;
  while (!(await fixtureEntry.count()) && currentPage < 20 && await next.isEnabled()) {
    await next.click();
    currentPage++;
    await expect(nav.getByText(`Page ${currentPage}`, { exact: true })).toBeVisible();
  }
  await expect(fixtureEntry).toBeVisible();
  while (currentPage > 1) {
    await nav.getByRole("button", { name: "Previous" }).click();
    currentPage--;
    await expect(nav.getByText(`Page ${currentPage}`, { exact: true })).toBeVisible();
  }
  await expect(slots.first()).toHaveText(first, { useInnerText: true });

  const scheduleDoctor = await db.from("staff_profiles").insert({
    role: "doctor", first_name: "Fictional", last_name: `Pagination ${code}`, email: `pagination-${code}@example.test`,
  }).select("id").single();
  if (scheduleDoctor.error) throw scheduleDoctor.error;
  const windows = Array.from({ length: 24 }, (_, index) => ({
    doctor_staff_id: scheduleDoctor.data.id,
    starts_at: startsAt(index + 10),
    ends_at: new Date(Date.parse(startsAt(index + 10)) + 1800_000).toISOString(),
  }));
  const [workingHours, leave] = await Promise.all([
    db.from("doctor_availability").insert(windows),
    db.from("doctor_unavailable_periods").insert(windows),
  ]);
  if (workingHours.error || leave.error) throw workingHours.error ?? leave.error;
  await page.goto("/admin/schedules");
  const openingHours = await page.request.get(`${adminSchedules}?view=hours`);
  expect(openingHours.ok()).toBe(true);
  expect(Object.keys(await openingHours.json())).toEqual(["hours"]);
  const clinicSchedule = page.getByRole("region", { name: "Doctor schedules and leave" });
  const leavePages = clinicSchedule.getByRole("navigation", { name: "Leave pages" });
  const windowPages = clinicSchedule.getByRole("navigation", { name: "Working window pages" });
  await expect(leavePages.getByText("Page 1", { exact: true })).toBeVisible();
  await expect(windowPages.getByText("Page 1", { exact: true })).toBeVisible();
  await leavePages.getByRole("button", { name: "Next" }).click();
  await expect(leavePages.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(windowPages.getByText("Page 1", { exact: true })).toBeVisible();
  await windowPages.getByRole("button", { name: "Next" }).click();
  await expect(windowPages.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(leavePages.getByText("Page 2", { exact: true })).toBeVisible();
});

test("FA-06 an offline walk-in completes care and returns under the same patient number", async ({ browser, baseURL }) => {
  test.skip(!active, "Set CAREQ_FA06_JOURNEY=1 only against a disposable local stack.");
  test.setTimeout(90_000);
  const db = displayFixtureDb();
  const desk = await browser.newContext({ baseURL });
  const nurse = await browser.newContext({ baseURL });
  const doctor = await browser.newContext({ baseURL });
  const lastName = `Offline ${randomUUID().slice(0, 8)}`;
  const dob = "1991-02-03";
  try {
    for (const [context, role] of [[desk, "reception"], [nurse, "nurse"], [doctor, "doctor"]] as const) {
      context.setDefaultTimeout(15_000);
      await signIn(context, role);
    }
    const reception = await desk.newPage();
    await reception.goto("/dashboard/arrivals");
    const register = async () => {
      await reception.getByRole("button", { name: "Register new patient" }).click();
      await reception.getByLabel("First name").fill("Fictional");
      await reception.getByLabel("Last name").fill(lastName);
      await reception.getByLabel("Date of birth").fill(dob);
      await reception.getByRole("button", { name: "Create patient" }).click();
    };
    await register();
    await expect(reception.getByText(new RegExp(`Selected:\\s*Fictional ${lastName}`))).toBeVisible();
    const patient = await db.from("patients").select("id,patient_number,email").eq("last_name", lastName).single();
    if (patient.error) throw patient.error;
    expect(patient.data.email).toBeNull();
    const issueTicket = async () => {
      const response = reception.waitForResponse((result) => result.url().endsWith("/api/visits/arrival") && result.request().method() === "POST");
      await reception.getByRole("button", { name: "Confirm arrival and issue ticket" }).click();
      const result = await response;
      expect(result.ok()).toBe(true);
      const visit: { ticketId: string; visitId: string } = await result.json();
      return visit;
    };
    const first = await issueTicket();
    expect((await progress(nurse, { ticketId: first.ticketId, expectedStatus: "waiting", nextStatus: "called" })).ok()).toBe(true);
    expect((await progress(nurse, { ticketId: first.ticketId, expectedStatus: "called", nextStatus: "with_nurse" })).ok()).toBe(true);
    const assessment = `/api/visits/${first.visitId}/assessment`;
    expect((await nurse.request.post(assessment, { data: {
      action: "complete", fields: { chief_complaint: "Fictional offline visit" },
    } })).ok()).toBe(true);
    expect((await doctor.request.get(assessment)).ok()).toBe(true);
    expect((await progress(doctor, { ticketId: first.ticketId, expectedStatus: "ready_for_doctor", nextStatus: "with_doctor" })).ok()).toBe(true);
    expect((await progress(doctor, { ticketId: first.ticketId, expectedStatus: "with_doctor", nextStatus: "completed" })).ok()).toBe(true);

    await reception.reload();
    await register();
    await expect(reception.getByLabel("Why is this a different patient?")).toBeVisible();
    await reception.getByRole("button", { name: new RegExp(patient.data.patient_number) }).click();
    await reception.getByRole("button", { name: "Confirm identity and select" }).click();
    const second = await issueTicket();
    expect(second.visitId).not.toBe(first.visitId);
    expect(second.ticketId).not.toBe(first.ticketId);
    const visits = await db.from("visits").select("id,patient_id,appointment_id,status")
      .in("id", [first.visitId, second.visitId]);
    expect(visits.data).toEqual(expect.arrayContaining([
      { id: first.visitId, patient_id: patient.data.id, appointment_id: null, status: "completed" },
      { id: second.visitId, patient_id: patient.data.id, appointment_id: null, status: "queued" },
    ]));
    const profiles = await db.from("patients").select("id", { count: "exact", head: true }).eq("last_name", lastName);
    expect(profiles.count).toBe(1);
  } finally {
    await Promise.all([desk.close(), nurse.close(), doctor.close()]);
  }
});
