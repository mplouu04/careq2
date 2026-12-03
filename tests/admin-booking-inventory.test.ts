import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createServiceClient } from "@/lib/supabase/service";
import { disposableDatabaseRequested } from "./disposable-database";
import { listAvailableSlots } from "@/lib/appointments/availability";
import { fromZonedTime } from "date-fns-tz";
import type { Json } from "@/types/database";

describe.skipIf(!disposableDatabaseRequested || !process.env.SUPABASE_SERVICE_ROLE_KEY)("administrator booking inventory", () => {
  it("serializes duplicate windows and rejects a partly overlapping batch without writes", async () => {
    const db = createServiceClient();
    const admin = await db.from("staff_profiles").select("id").eq("role", "admin").eq("is_active", true).limit(1).single();
    const doctor = await db.from("staff_profiles").insert({
      first_name: "Fictional", last_name: "Overlap", role: "doctor", email: `overlap.${randomUUID()}@example.test`,
    }).select("id").single();
    if (admin.error || doctor.error) throw admin.error ?? doctor.error;
    const day = new Date(Date.now() + 9 * 86400_000);
    const date = day.toISOString().slice(0, 10);
    const through = new Date(day.getTime() + 7 * 86400_000).toISOString().slice(0, 10);
    const input = { action: "availability_add", doctorId: doctor.data.id,
      from: date, through: date, opens: "09:00", closes: "10:00", weekdays: [day.getUTCDay()] };
    const submit = (p_change: Json) => db.rpc("manage_booking_inventory", { p_actor: admin.data.id, p_change });
    const results = await Promise.all([submit(input), submit(input)]);
    expect(results.filter((result) => !result.error)).toHaveLength(1);
    expect(results.find((result) => result.error)?.error?.message).toBe("doctor_window_overlap");
    expect((await submit({ ...input, through, opens: "09:30", closes: "10:30" })).error?.message).toBe("doctor_window_overlap");
    const windows = () => db.from("doctor_availability").select("id").eq("doctor_staff_id", doctor.data.id);
    expect((await windows()).data).toHaveLength(1);
    const audit = await db.from("audit_events").select("id").eq("action", "availability_add")
      .eq("after_data->>doctorId", doctor.data.id);
    expect(audit.error).toBeNull();
    expect(audit.data).toHaveLength(1);
    expect((await submit({ ...input, opens: "10:00", closes: "11:00" })).error).toBeNull();
    expect((await windows()).data).toHaveLength(2);
  });

  it("publishes new duration-based slots and preserves reservations when reducing capacity", async () => {
    const db = createServiceClient();
    const admin = await db.from("staff_profiles").select("id").eq("role", "admin").eq("is_active", true).limit(1).single();
    const nurse = await db.from("staff_profiles").select("id").eq("role", "nurse").eq("is_active", true).limit(1).single();
    if (admin.error || nurse.error) throw admin.error ?? nurse.error;
    const key = randomUUID().slice(0, 8);
    const service = await db.from("clinic_services").insert({
      code: `INV-${key}`, name: `Fictional inventory ${key}`, default_duration_minutes: 35,
    }).select("id,code").single();
    if (service.error) throw service.error;
    const days = await db.from("clinic_operating_hours").select("weekday,opens_local").eq("is_closed", false);
    if (days.error) throw days.error;
    expect(days.data.length).toBeGreaterThan(0);
    const calendar = new Date(Date.now() + 5 * 86400_000);
    while (!days.data.some((day) => day.weekday === calendar.getUTCDay())) calendar.setUTCDate(calendar.getUTCDate() + 1);
    const date = calendar.toISOString().slice(0, 10);
    const opens = days.data.find((day) => day.weekday === calendar.getUTCDay())?.opens_local.slice(0, 5);
    const starts = `${date}T${opens}`;
    const change = { action: "slot_add", serviceId: service.data.id, starts, capacity: 2 };
    const manage = (p_change: Json) =>
      db.rpc("manage_booking_inventory", { p_actor: admin.data.id, p_change });
    const reject = await db.rpc("manage_booking_inventory", { p_actor: nurse.data.id, p_change: change });
    expect(reject.error?.code).toBe("42501");
    expect((await manage(change)).error).toBeNull();
    const [slot] = await listAvailableSlots({ date, serviceCode: service.data.code });
    expect(slot?.remaining).toBe(2);
    expect(Date.parse(slot.endsAt) - Date.parse(slot.startsAt)).toBe(35 * 60_000);
    expect((await db.from("clinic_services").update({ default_duration_minutes: 50 }).eq("id", service.data.id)).error).toBeNull();
    expect((await listAvailableSlots({ date, serviceCode: service.data.code }))[0].endsAt).toBe(slot.endsAt);
    for (const first of ["First", "Second"]) {
      const patient = await db.from("patients").insert({
        first_name: first, last_name: `Fictional ${key}`, date_of_birth: "1990-01-01",
      }).select("id").single();
      if (patient.error) throw patient.error;
      expect((await db.rpc("reserve_appointment_capacity", {
        p_slot_id: slot.id, p_patient_id: patient.data.id, p_service_id: service.data.id,
      })).error).toBeNull();
    }
    expect((await manage({ action: "slot_capacity", id: slot.id, capacity: 1 })).error?.message).toBe("capacity_conflict");
    expect((await manage({ action: "slot_remove", id: slot.id })).error?.message).toBe("capacity_conflict");
    const audit = await db.from("audit_events").select("actor_staff_id,action").eq("entity_id", slot.id);
    expect(audit.data).toContainEqual({ actor_staff_id: admin.data.id, action: "slot_add" });
    expect((await db.from("appointments").select("id").eq("capacity_slot_id", slot.id)).data).toHaveLength(2);
    expect(Date.parse(slot.startsAt)).toBe(fromZonedTime(starts, "Asia/Manila").getTime());
    expect((await db.from("clinic_services").update({ is_active: false }).eq("id", service.data.id)).error).toBeNull();
  });

  it("materializes recurring doctor hours and blocks leave over existing reservations", async () => {
    const db = createServiceClient();
    const admin = await db.from("staff_profiles").select("id").eq("role", "admin").eq("is_active", true).limit(1).single();
    const key = randomUUID().slice(0, 8);
    const doctor = await db.from("staff_profiles").insert({
      first_name: "Fictional", last_name: "Schedule", role: "doctor", email: `schedule.${key}@careq.local`, is_active: true,
    }).select("id").single();
    const service = await db.from("clinic_services").insert({
      code: `LEAVE-${key}`, name: `Fictional leave ${key}`, default_duration_minutes: 20,
    }).select("id").single();
    if (admin.error || doctor.error || service.error) throw admin.error ?? doctor.error ?? service.error;
    const days = await db.from("clinic_operating_hours").select("weekday,opens_local").eq("is_closed", false);
    if (days.error) throw days.error;
    expect(days.data.length).toBeGreaterThan(0);
    const calendar = new Date(Date.now() + 7 * 86400_000);
    while (!days.data.some((day) => day.weekday === calendar.getUTCDay())) calendar.setUTCDate(calendar.getUTCDate() + 1);
    const date = calendar.toISOString().slice(0, 10);
    const opens = days.data.find((day) => day.weekday === calendar.getUTCDay())?.opens_local.slice(0, 5) ?? "";
    const through = new Date(calendar.getTime() + 7 * 86400_000).toISOString().slice(0, 10);
    const closeTime = new Date(Date.parse(`${date}T${opens}:00Z`) + 3_600_000).toISOString().slice(11, 16);
    const manage = (p_change: Json) => db.rpc("manage_booking_inventory", { p_actor: admin.data.id, p_change });
    expect((await manage({ action: "availability_add", doctorId: doctor.data.id,
      from: date, through, opens, closes: closeTime, weekdays: [calendar.getUTCDay()] })).error).toBeNull();
    expect((await manage({ action: "slot_add", serviceId: service.data.id, starts: `${date}T${opens}`, capacity: 2 })).error).toBeNull();
    const windows = await db.from("doctor_availability").select("id").eq("doctor_staff_id", doctor.data.id).order("starts_at");
    const slot = await db.from("clinic_capacity_slots").select("id").eq("service_id", service.data.id).single();
    const patient = await db.from("patients").insert({
      first_name: "Fictional", last_name: `Schedule ${key}`, date_of_birth: "1990-01-01",
    }).select("id").single();
    if (windows.error || slot.error || patient.error) throw windows.error ?? slot.error ?? patient.error;
    expect(windows.data).toHaveLength(2);
    const windowId = windows.data[0].id;
    expect((await db.rpc("reserve_appointment_capacity", {
      p_slot_id: slot.data.id, p_patient_id: patient.data.id, p_service_id: service.data.id,
      p_preferred_doctor_staff_id: doctor.data.id, p_auto_confirmed: true,
    })).error).toBeNull();
    expect((await manage({ action: "leave_add", doctorId: doctor.data.id,
      starts: `${date}T${opens}`, ends: `${date}T${closeTime}` })).error?.message).toBe("doctor_booking_conflict");
    expect((await manage({ action: "availability_remove", id: windowId })).error?.message).toBe("doctor_booking_conflict");
    expect((await db.from("doctor_availability").select("is_active").eq("id", windowId).single()).data?.is_active).toBe(true);
    expect((await db.from("clinic_services").update({ is_active: false }).eq("id", service.data.id)).error).toBeNull();
  });
});
