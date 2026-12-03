import { describe, it, expect, beforeAll } from "vitest";
import fs from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { disposableDatabaseRequested } from "./disposable-database";
import {
  bookAppointment,
  cancelAppointment,
  listPatientAppointments,
  rescheduleAppointment,
} from "@/lib/appointments/booking";
import { listAvailableDates, listAvailableSlots } from "@/lib/appointments/availability";
import type { StaffSession } from "@/lib/auth/staff";

const ROOT = path.resolve(__dirname, "..");

function loadEnvFile(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env.local.staff"));

const run =
  disposableDatabaseRequested &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

function serviceClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

function receptionSession(): StaffSession {
  return {
    userId: "auth-reception",
    staff: {
      id: "00000000-0000-4000-8000-0000000000a2",
      first_name: "Riley",
      last_name: "Reception",
      email: "fictional.reception@careq.local",
      role: "receptionist",
      is_active: true,
    },
  };
}

function nurseSession(): StaffSession {
  return {
    userId: "auth-nurse",
    staff: {
      id: "00000000-0000-4000-8000-0000000000a3",
      first_name: "Noah",
      last_name: "Nurse",
      email: "fictional.nurse@careq.local",
      role: "nurse",
      is_active: true,
    },
  };
}

/** Next open Manila weekday (Mon–Sat) at hour, starting daysAhead from today. */
function manilaMorningIso(daysAhead: number, hour = 9): { start: string; end: string } {
  const now = new Date();
  const manilaNow = new Date(now.getTime() + 8 * 60 * 60_000);
  let cursor = Date.UTC(
    manilaNow.getUTCFullYear(),
    manilaNow.getUTCMonth(),
    manilaNow.getUTCDate() + daysAhead,
    12,
    0,
    0
  );
  for (let i = 0; i < 8; i++) {
    const probe = new Date(cursor);
    if (probe.getUTCDay() !== 0) {
      const startUtc = Date.UTC(
        probe.getUTCFullYear(),
        probe.getUTCMonth(),
        probe.getUTCDate(),
        hour - 8,
        0,
        0
      );
      return {
        start: new Date(startUtc).toISOString(),
        end: new Date(startUtc + 60 * 60_000).toISOString(),
      };
    }
    cursor += 24 * 60 * 60_000;
  }
  throw new Error("no open Manila weekday found");
}

async function ensureManilaSlots(db: SupabaseClient) {
  const { data: svc } = await db.from("clinic_services").select("id, code").eq("code", "GEN").single();
  if (!svc) throw new Error("GEN service missing");

  const { start, end } = manilaMorningIso(3, 9);
  const { data: existing } = await db
    .from("clinic_capacity_slots")
    .select("id, slot_starts_at, capacity_total, capacity_reserved")
    .eq("service_id", svc.id)
    .eq("slot_starts_at", start)
    .maybeSingle();

  if (existing) {
    await db
      .from("clinic_capacity_slots")
      .update({
        capacity_total: Math.max(existing.capacity_total, 8),
        capacity_reserved: Math.min(existing.capacity_reserved, 6),
      })
      .eq("id", existing.id);
    const { data: refreshed } = await db
      .from("clinic_capacity_slots")
      .select("id, slot_starts_at, capacity_total, capacity_reserved")
      .eq("id", existing.id)
      .single();
    return { serviceId: svc.id as string, slots: [refreshed!] };
  }

  const { data: inserted, error } = await db
    .from("clinic_capacity_slots")
    .insert({
      service_id: svc.id,
      slot_starts_at: start,
      slot_ends_at: end,
      capacity_total: 8,
      capacity_reserved: 0,
    })
    .select("id, slot_starts_at, capacity_total, capacity_reserved")
    .single();
  if (error || !inserted) throw error ?? new Error("slot create failed");
  return { serviceId: svc.id as string, slots: [inserted] };
}

async function ensureSlot(
  db: SupabaseClient,
  serviceId: string,
  daysAhead: number,
  hour: number,
  cap: number
) {
  const { start, end } = manilaMorningIso(daysAhead, hour);
  const { data: existing } = await db
    .from("clinic_capacity_slots")
    .select("id")
    .eq("service_id", serviceId)
    .eq("slot_starts_at", start)
    .maybeSingle();
  if (existing) {
    await db
      .from("appointments")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancel_note: "test reset",
      })
      .eq("capacity_slot_id", existing.id)
      .not("status", "in", "(cancelled,no_show)");
    await db
      .from("clinic_capacity_slots")
      .update({ capacity_total: cap, capacity_reserved: 0 })
      .eq("id", existing.id);
    return existing.id as string;
  }
  const { data, error } = await db
    .from("clinic_capacity_slots")
    .insert({
      service_id: serviceId,
      slot_starts_at: start,
      slot_ends_at: end,
      capacity_total: cap,
      capacity_reserved: 0,
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("ensureSlot failed");
  return data.id as string;
}

async function createPatient(db: SupabaseClient, label: string) {
  const id = crypto.randomUUID();
  const suffix = id.replace(/-/g, "").slice(0, 10);
  const { error } = await db.from("patients").insert({
    id,
    first_name: "Test",
    last_name: label,
    date_of_birth: "1990-01-15",
    sex: "X",
    phone_e164: `+63917${suffix}`.slice(0, 16),
  });
  if (error) throw error;
  return id;
}

describe("CF-04C appointments (local integration)", () => {
  beforeAll(() => {
    if (!run) console.warn("Skipping CF-04C integration — local careq_clean required");
  });

  it.skipIf(!run)("ordinary booking without doctor selection", async () => {
    const db = serviceClient();
    const { serviceId, slots } = await ensureManilaSlots(db);
    const slot = slots.find((s) => s.capacity_reserved < s.capacity_total)!;
    const patientId = await createPatient(db, "Ord");
    const result = await bookAppointment({
      patientId,
      slotId: slot.id,
      serviceId,
      idempotencyKey: `ord-${patientId}`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { data: appt } = await db
      .from("appointments")
      .select("preferred_doctor_staff_id, status, capacity_slot_id")
      .eq("id", result.appointmentId)
      .single();
    expect(appt?.preferred_doctor_staff_id).toBeNull();
    expect(["confirmed", "pending"]).toContain(appt?.status);

    const { count } = await db
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("appointment_id", result.appointmentId);
    expect(count ?? 0).toBe(0);

    const { count: tickets } = await db
      .from("queue_tickets")
      .select("id", { count: "exact", head: true })
      .eq("visit_id", "00000000-0000-0000-0000-000000000000");
    expect(tickets ?? 0).toBe(0);
  });

  it.skipIf(!run)("staff-assisted booking without email + nurse forbidden", async () => {
    const db = serviceClient();
    const { serviceId, slots } = await ensureManilaSlots(db);
    const slot = slots.find((s) => s.capacity_reserved < s.capacity_total)!;
    const patientId = await createPatient(db, "Staff");
    const ok = await bookAppointment({
      patientId,
      slotId: slot.id,
      serviceId,
      bookedByStaffId: receptionSession().staff.id,
      idempotencyKey: `staff-${patientId}`,
    });
    expect(ok.ok).toBe(true);

    const denied = await cancelAppointment({
      appointmentId: ok.ok ? ok.appointmentId : "",
      staff: nurseSession(),
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);
  });

  it.skipIf(!run)("cross-patient access denied; owner can list", async () => {
    const db = serviceClient();
    const { serviceId, slots } = await ensureManilaSlots(db);
    const slot = slots.find((s) => s.capacity_reserved < s.capacity_total)!;
    const owner = await createPatient(db, "Own");
    const other = await createPatient(db, "Oth");
    const booked = await bookAppointment({
      patientId: owner,
      slotId: slot.id,
      serviceId,
      idempotencyKey: `own-${owner}`,
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    const denied = await cancelAppointment({
      appointmentId: booked.appointmentId,
      patientId: other,
    });
    expect(denied.ok).toBe(false);

    const list = await listPatientAppointments(owner);
    expect(list.some((a) => a.id === booked.appointmentId)).toBe(true);
    const otherList = await listPatientAppointments(other);
    expect(otherList.some((a) => a.id === booked.appointmentId)).toBe(false);
  });

  it.skipIf(!run)("unavailable / full slot and patient overlap", async () => {
    const db = serviceClient();
    const { serviceId } = await ensureManilaSlots(db);
    const slotId = await ensureSlot(db, serviceId, 8, 9, 1);

    const p1 = await createPatient(db, "Full1");
    const p2 = await createPatient(db, "Full2");
    const first = await bookAppointment({
      patientId: p1,
      slotId,
      serviceId,
      idempotencyKey: `full-${p1}`,
    });
    expect(first.ok).toBe(true);
    const second = await bookAppointment({
      patientId: p2,
      slotId,
      serviceId,
      idempotencyKey: `full-${p2}`,
    });
    expect(second.ok).toBe(false);

    const overlap = await bookAppointment({
      patientId: p1,
      slotId,
      serviceId,
      idempotencyKey: `overlap-${p1}`,
    });
    expect(overlap.ok).toBe(false);
  });

  it.skipIf(!run)("idempotent duplicate submission", async () => {
    const db = serviceClient();
    const { serviceId, slots } = await ensureManilaSlots(db);
    const slot = slots.find((s) => s.capacity_reserved < s.capacity_total)!;
    const patientId = await createPatient(db, "Idem");
    const key = `idem-${patientId}`;
    const input = { patientId, slotId: slot.id, serviceId, idempotencyKey: key };
    const [a, b] = await Promise.all([bookAppointment(input), bookAppointment(input)]);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.appointmentId).toBe(b.appointmentId);
    expect(await bookAppointment(input)).toEqual(a);
    const otherPatient = await createPatient(db, "IdemOtherOwner");
    expect(await bookAppointment({ ...input, patientId: otherPatient })).toMatchObject({
      ok: false,
      status: 409,
    });
    const { data: finalSlot, error } = await db.from("clinic_capacity_slots")
      .select("capacity_reserved").eq("id", slot.id).single();
    expect(error).toBeNull();
    expect(finalSlot?.capacity_reserved).toBe(slot.capacity_reserved + 1);
  });

  it.skipIf(!run)("cancel releases capacity; reschedule success and failed preserves original", async () => {
    const db = serviceClient();
    const { serviceId } = await ensureManilaSlots(db);
    const slotA = await ensureSlot(db, serviceId, 11, 9, 2);
    const slotB = await ensureSlot(db, serviceId, 11, 11, 2);
    const patientId = await createPatient(db, "Resch");
    const booked = await bookAppointment({
      patientId,
      slotId: slotA,
      serviceId,
      idempotencyKey: `resch-${patientId}`,
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    const { data: before } = await db
      .from("clinic_capacity_slots")
      .select("capacity_reserved")
      .eq("id", slotA)
      .single();

    const cancelled = await cancelAppointment({
      appointmentId: booked.appointmentId,
      staff: receptionSession(),
      note: "patient request",
    });
    expect(cancelled.ok).toBe(true);
    const { data: afterCancel } = await db
      .from("clinic_capacity_slots")
      .select("capacity_reserved")
      .eq("id", slotA)
      .single();
    expect(afterCancel!.capacity_reserved).toBe((before!.capacity_reserved as number) - 1);

    // Fresh booking for reschedule path
    const again = await bookAppointment({
      patientId,
      slotId: slotA,
      serviceId,
      idempotencyKey: `resch2-${patientId}`,
    });
    expect(again.ok).toBe(true);
    if (!again.ok) return;

    const moved = await rescheduleAppointment({
      appointmentId: again.appointmentId,
      newSlotId: slotB,
      staff: receptionSession(),
      idempotencyKey: `move-${patientId}`,
    });
    expect(moved.ok).toBe(true);

    const { data: oldRow } = await db
      .from("appointments")
      .select("status")
      .eq("id", again.appointmentId)
      .single();
    expect(oldRow?.status).toBe("cancelled");

    const failSlot = await ensureSlot(db, serviceId, 14, 9, 1);
    // Fill failSlot
    const filler = await createPatient(db, "Fill");
    await bookAppointment({
      patientId: filler,
      slotId: failSlot,
      serviceId,
      idempotencyKey: `fill-${filler}`,
    });

    const keepPatient = await createPatient(db, "Keep");
    const keep = await bookAppointment({
      patientId: keepPatient,
      slotId: slotA,
      serviceId,
      idempotencyKey: `keep-${keepPatient}`,
    });
    expect(keep).toMatchObject({ ok: true });
    if (!keep.ok) return;

    const failed = await rescheduleAppointment({
      appointmentId: keep.appointmentId,
      newSlotId: failSlot,
      staff: receptionSession(),
      idempotencyKey: `failmove-${keep.appointmentId}`,
    });
    expect(failed.ok).toBe(false);

    const { data: preserved } = await db
      .from("appointments")
      .select("status, capacity_slot_id")
      .eq("id", keep.appointmentId)
      .single();
    expect(preserved?.status).not.toBe("cancelled");
    expect(preserved?.capacity_slot_id).toBe(slotA);
  });

  it.skipIf(!run)("follow-up without completed visit fails; availability hides private fields", async () => {
    const db = serviceClient();
    const { serviceId, slots } = await ensureManilaSlots(db);
    const slot = slots.find((s) => s.capacity_reserved < s.capacity_total)!;
    const patientId = await createPatient(db, "Fu");
    const deferred = await bookAppointment({
      patientId,
      slotId: slot.id,
      serviceId,
      followUpFromDoctorStaffId: "00000000-0000-4000-8000-0000000000a4",
    });
    expect(deferred.ok).toBe(false);

    const dates = await listAvailableDates("GEN");
    expect(Array.isArray(dates)).toBe(true);
    if (dates[0]) {
      const daySlots = await listAvailableSlots({ date: dates[0].date, serviceCode: "GEN" });
      for (const s of daySlots) {
        expect(s).not.toHaveProperty("doctorEmail");
        expect(s).not.toHaveProperty("patientId");
        expect(Object.keys(s).sort()).toEqual(
          ["endsAt", "id", "remaining", "serviceCode", "serviceId", "serviceName", "startsAt"].sort()
        );
      }
    }
  });

  it.skipIf(!run)("mandatory concurrency: one remaining capacity, two patients", async () => {
    const dbA = serviceClient();
    const dbB = serviceClient();
    const { data: svc } = await dbA.from("clinic_services").select("id").eq("code", "GEN").single();
    const slotId = await ensureSlot(dbA, svc!.id as string, 9, 9, 1);

    const p1 = await createPatient(dbA, "C1");
    const p2 = await createPatient(dbA, "C2");

    const [r1, r2] = await Promise.all([
      dbA.rpc("reserve_appointment_capacity", {
        p_slot_id: slotId,
        p_patient_id: p1,
        p_service_id: svc!.id,
        p_auto_confirmed: true,
        p_idempotency_key: `conc-a-${p1}`,
      }),
      dbB.rpc("reserve_appointment_capacity", {
        p_slot_id: slotId,
        p_patient_id: p2,
        p_service_id: svc!.id,
        p_auto_confirmed: true,
        p_idempotency_key: `conc-b-${p2}`,
      }),
    ]);

    const successes = [r1, r2].filter((r) => !r.error && r.data);
    const failures = [r1, r2].filter((r) => r.error);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);

    const { data: finalSlot } = await dbA
      .from("clinic_capacity_slots")
      .select("capacity_reserved, capacity_total")
      .eq("id", slotId)
      .single();
    expect(finalSlot!.capacity_reserved).toBeLessThanOrEqual(finalSlot!.capacity_total);
    expect(finalSlot!.capacity_reserved).toBe(1);

    const { data: appts } = await dbA
      .from("appointments")
      .select("id")
      .eq("capacity_slot_id", slotId)
      .not("status", "in", "(cancelled,no_show)");
    expect(appts ?? []).toHaveLength(1);
  });

  it.skipIf(!run)("concurrent overlapping bookings for one patient use only one slot", async () => {
    const clients = [serviceClient(), serviceClient()];
    const db = clients[0];
    const { data: service, error: serviceError } = await db.from("clinic_services")
      .select("id").eq("code", "GEN").single();
    if (serviceError || !service) throw serviceError ?? new Error("GEN service is missing");
    const patientId = await createPatient(db, "ConcurrentOverlappingSlots");
    const morning = Date.parse(manilaMorningIso(13, 9).start);
    const ranges = [17, 47].map((offset) => ({
      service_id: service.id,
      slot_starts_at: new Date(morning + offset * 60_000).toISOString(),
      slot_ends_at: new Date(morning + (offset + 60) * 60_000).toISOString(),
      capacity_total: 20,
    }));
    const { error: provisionError } = await db.from("clinic_capacity_slots").upsert(ranges, {
      onConflict: "service_id,slot_starts_at,slot_ends_at",
      ignoreDuplicates: true,
    });
    if (provisionError) throw provisionError;
    const readSlots = async () => {
      const { data, error } = await db.from("clinic_capacity_slots")
        .select("id,capacity_reserved")
        .eq("service_id", service.id)
        .in("slot_starts_at", ranges.map((range) => range.slot_starts_at));
      if (error) throw error;
      expect(data).toHaveLength(2);
      return data;
    };
    const before = await readSlots();
    const results = await Promise.all(before.map((slot, index) =>
      clients[index].rpc("reserve_appointment_capacity", {
        p_slot_id: slot.id,
        p_patient_id: patientId,
        p_service_id: service.id,
        p_idempotency_key: `overlap-${patientId}-${index}`,
      }),
    ));
    expect(results.filter((result) => !result.error && result.data)).toHaveLength(1);
    expect(results.filter((result) => result.error).map((result) => result.error?.message))
      .toEqual(["patient_overlap"]);
    const total = (slots: typeof before) => slots.reduce((sum, slot) => sum + slot.capacity_reserved, 0);
    expect(total(await readSlots())).toBe(total(before) + 1);
  });

  it.skipIf(!run)("concurrent named-doctor bookings against shared capacity", async () => {
    const dbA = serviceClient();
    const dbB = serviceClient();
    const { data: svc } = await dbA.from("clinic_services").select("id").eq("code", "GEN").single();
    const doctorId = "00000000-0000-4000-8000-0000000000a4";
    const { start, end } = manilaMorningIso(10, 9);
    const slotId = await ensureSlot(dbA, svc!.id as string, 10, 9, 1);

    const sharedWindow = {
      doctor_staff_id: doctorId,
      service_id: svc!.id,
      starts_at: start,
      ends_at: end,
      capacity_override: 2,
      is_active: true,
    };
    const currentWindow = await dbA.from("doctor_availability").select("id").match(sharedWindow).limit(1).maybeSingle();
    if (currentWindow.error) throw currentWindow.error;
    if (!currentWindow.data) {
      const inserted = await dbA.from("doctor_availability").insert(sharedWindow);
      expect(inserted.error).toBeNull();
    }

    const p1 = await createPatient(dbA, "ND1");
    const p2 = await createPatient(dbA, "ND2");

    const [r1, r2] = await Promise.all([
      dbA.rpc("reserve_appointment_capacity", {
        p_slot_id: slotId,
        p_patient_id: p1,
        p_service_id: svc!.id,
        p_preferred_doctor_staff_id: doctorId,
        p_auto_confirmed: true,
        p_idempotency_key: `nd-a-${p1}`,
      }),
      dbB.rpc("reserve_appointment_capacity", {
        p_slot_id: slotId,
        p_patient_id: p2,
        p_service_id: svc!.id,
        p_preferred_doctor_staff_id: doctorId,
        p_auto_confirmed: true,
        p_idempotency_key: `nd-b-${p2}`,
      }),
    ]);

    const successes = [r1, r2].filter((r) => !r.error && r.data);
    expect(successes).toHaveLength(1);

    const { data: finalSlot } = await dbA
      .from("clinic_capacity_slots")
      .select("capacity_reserved")
      .eq("id", slotId)
      .single();
    expect(finalSlot!.capacity_reserved).toBe(1);
  });

  it("availability route exists and booking lib has no archived tables", () => {
    const booking = fs.readFileSync(path.join(ROOT, "lib/appointments/booking.ts"), "utf8");
    const avail = fs.readFileSync(path.join(ROOT, "lib/appointments/availability.ts"), "utf8");
    const route = fs.readFileSync(path.join(ROOT, "app/api/appointments/route.ts"), "utf8");
    expect(booking).not.toMatch(/appointment_types|doctor_schedules|checkins/);
    expect(avail).not.toMatch(/appointment_types|doctor_schedules|checkins/);
    expect(route).toMatch(/getPatientSession|requireStaff/);
  });

  it.skipIf(!run)("honors the previous consulting doctor across schedule, capacity and eligibility changes", async () => {
    const db = serviceClient();
    const { data: service, error: serviceError } = await db.from("clinic_services")
      .select("id").eq("code", "GEN").single();
    if (serviceError || !service) throw serviceError ?? new Error("Missing fixture service");
    const { start, end } = manilaMorningIso(15, 10);
    const slotId = await ensureSlot(db, service.id, 15, 10, 4);
    const patientId = await createPatient(db, "FollowUp");
    const otherPatientId = await createPatient(db, "OtherFollowUp");
    const { data: doctor, error: doctorError } = await db.from("staff_profiles").insert({
      first_name: "Fictional", last_name: "Follow-up clinician", email: `doctor.${crypto.randomUUID()}@careq.local`,
      role: "doctor", is_active: true,
    }).select("id").single();
    if (doctorError || !doctor) throw doctorError ?? new Error("Missing fixture doctor");
    const { error: historyError } = await db.from("visits").insert(
      [patientId, otherPatientId].map((id) => ({
        patient_id: id, service_id: service.id, status: "completed", consulting_doctor_staff_id: doctor.id,
      })),
    );
    expect(historyError).toBeNull();
    const reserve = (id: string) => db.rpc("reserve_appointment_capacity", {
      p_patient_id: id, p_slot_id: slotId, p_service_id: service.id, p_follow_up_from_doctor_staff_id: doctor.id,
    });
    expect((await reserve(patientId)).error?.message).toBe("doctor_not_scheduled");
    const { error: scheduleError } = await db.from("doctor_availability").insert({
      doctor_staff_id: doctor.id, service_id: service.id, starts_at: start, ends_at: end, capacity_override: 1,
    });
    expect(scheduleError).toBeNull();
    const accepted = await reserve(patientId);
    expect(accepted.error).toBeNull();
    const { data: booked } = await db.from("appointments").select("preferred_doctor_staff_id")
      .eq("id", accepted.data).single();
    expect(booked?.preferred_doctor_staff_id).toBe(doctor.id);
    expect((await reserve(otherPatientId)).error?.message).toBe("doctor_capacity_unavailable");
    const { error: blockError } = await db.from("doctor_unavailable_periods").insert({
      doctor_staff_id: doctor.id, starts_at: start, ends_at: end,
    });
    expect(blockError).toBeNull();
    expect((await reserve(otherPatientId)).error?.message).toBe("doctor_unavailable");
    const { error: inactiveError } = await db.from("staff_profiles").update({ is_active: false }).eq("id", doctor.id);
    expect(inactiveError).toBeNull();
    expect((await reserve(otherPatientId)).error?.message).toBe("doctor_ineligible");
    const ordinary = await db.rpc("reserve_appointment_capacity", {
      p_patient_id: otherPatientId, p_slot_id: slotId, p_service_id: service.id,
    });
    expect(ordinary.error).toBeNull();
    const { data: clinicFirst } = await db.from("appointments").select("preferred_doctor_staff_id")
      .eq("id", ordinary.data).single();
    expect(clinicFirst?.preferred_doctor_staff_id).toBeNull();
  });

  it.skipIf(!run)("hides inactive and out-of-window capacity and enforces both checks during reservation", async () => {
    const db = serviceClient();
    const code = `FA04-${crypto.randomUUID().slice(0, 8)}`;
    const { data: service, error: serviceError } = await db.from("clinic_services")
      .insert({ code, name: `Fictional capacity ${code}`, default_duration_minutes: 20, is_active: false }).select("id").single();
    if (serviceError || !service) throw serviceError ?? new Error("Missing fixture service");
    const slotId = await ensureSlot(db, service.id, 5, 9, 2);
    const bookedDate = new Date(Date.parse(manilaMorningIso(5).start) + 8 * 3_600_000).toISOString().slice(0, 10);
    const patientId = await createPatient(db, "CapacityGuard");
    const reserve = (id: string) => db.rpc("reserve_appointment_capacity", {
      p_patient_id: patientId, p_slot_id: id, p_service_id: service.id,
    });
    expect(await listAvailableDates(code)).toEqual([]);
    expect(await listAvailableSlots({ date: bookedDate, serviceCode: code })).toEqual([]);
    expect((await reserve(slotId)).error?.message).toBe("service_unavailable");
    expect((await db.from("clinic_services").update({ is_active: true }).eq("id", service.id)).error).toBeNull();
    expect(await listAvailableDates(code)).toContainEqual({ date: bookedDate, hasAvailability: true });
    expect(await listAvailableSlots({ date: bookedDate, serviceCode: code })).toEqual([
      expect.objectContaining({ id: slotId }),
    ]);
    const { data: settings, error: settingsError } = await db.from("clinic_booking_settings")
      .select("max_advance_days").eq("id", 1).single();
    if (settingsError || !settings) throw settingsError ?? new Error("Missing booking settings");
    const daysAhead = settings.max_advance_days + 2;
    const farSlot = await ensureSlot(db, service.id, daysAhead, 9, 2);
    const farDate = new Date(Date.parse(manilaMorningIso(daysAhead).start) + 8 * 3_600_000).toISOString().slice(0, 10);
    expect(await listAvailableSlots({ date: farDate, serviceCode: code })).toEqual([]);
    expect((await reserve(farSlot)).error?.message).toBe("slot_too_far");
    expect((await db.from("clinic_services").update({ is_active: false }).eq("id", service.id)).error).toBeNull();
  });
});
