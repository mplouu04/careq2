import { CLINIC_TIMEZONE, clinicLocalParts, getClinicOperatingHours, isWithinClinicHours } from "@/lib/clinic-hours";
import { createServiceClient } from "@/lib/supabase/service";
import { fromZonedTime } from "date-fns-tz";

export type PublicSlot = {
  id: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  startsAt: string;
  endsAt: string;
  remaining: number;
};

export type PublicDateSummary = {
  date: string;
  hasAvailability: boolean;
};

function addDays(date: string, days: number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Public availability — no private staff or patient fields. */
export async function listAvailableDates(serviceCode?: string): Promise<PublicDateSummary[]> {
  const service = createServiceClient();
  const [{ data: settings, error: settingsError }, hoursRows] = await Promise.all([
    service
      .from("clinic_booking_settings")
      .select("timezone, min_lead_minutes, max_advance_days")
      .eq("id", 1)
      .maybeSingle(),
    getClinicOperatingHours(),
  ]);
  if (settingsError) throw settingsError;

  const tz = settings?.timezone ?? CLINIC_TIMEZONE;
  const lead = settings?.min_lead_minutes ?? 30;
  const maxDays = settings?.max_advance_days ?? 30;
  const minStart = new Date(Date.now() + lead * 60_000).toISOString();
  const hoursByDay = new Map(hoursRows.map((h) => [h.weekday, h]));
  const maxDate = addDays(clinicLocalParts(new Date(), tz).date, maxDays);

  let q = service
    .from("clinic_capacity_slots")
    .select("slot_starts_at, capacity_total, capacity_reserved, clinic_services!inner(code,is_active)")
    .eq("clinic_services.is_active", true)
    .gt("slot_starts_at", minStart)
    .lt("slot_starts_at", fromZonedTime(`${addDays(maxDate, 1)}T00:00:00`, tz).toISOString())
    .order("slot_starts_at");

  if (serviceCode) {
    q = q.eq("clinic_services.code", serviceCode);
  }

  const { data, error } = await q.limit(500);
  if (error) throw error;
  const byDate = new Map<string, boolean>();

  for (const row of data ?? []) {
    const remaining = row.capacity_total - row.capacity_reserved;
    if (remaining <= 0) continue;
    const local = clinicLocalParts(new Date(row.slot_starts_at), tz);
    if (!isWithinClinicHours(local.time, hoursByDay.get(local.weekday))) continue;
    byDate.set(local.date, true);
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, hasAvailability]) => ({ date, hasAvailability }));
}

export async function listAvailableSlots(params: {
  date: string;
  serviceCode?: string;
}): Promise<PublicSlot[]> {
  const service = createServiceClient();
  if (new Date(`${params.date}T00:00:00Z`).toJSON()?.slice(0, 10) !== params.date) return [];
  const [{ data: settings, error: settingsError }, hoursRows] = await Promise.all([
    service.from("clinic_booking_settings").select("timezone, min_lead_minutes, max_advance_days").eq("id", 1).maybeSingle(),
    getClinicOperatingHours(),
  ]);
  if (settingsError) throw settingsError;
  const tz = settings?.timezone ?? CLINIC_TIMEZONE;
  const lead = settings?.min_lead_minutes ?? 30;
  const minStart = new Date(Date.now() + lead * 60_000).toISOString();
  if (params.date > addDays(clinicLocalParts(new Date(), tz).date, settings?.max_advance_days ?? 30)) return [];
  const hoursByDay = new Map(hoursRows.map((h) => [h.weekday, h]));

  let query = service
    .from("clinic_capacity_slots")
    .select(
      "id, slot_starts_at, slot_ends_at, capacity_total, capacity_reserved, service_id, clinic_services!inner(id, code, name, is_active)"
    )
    .gt("slot_starts_at", minStart)
    .gte("slot_starts_at", fromZonedTime(`${params.date}T00:00:00`, tz).toISOString())
    .lt("slot_starts_at", fromZonedTime(`${addDays(params.date, 1)}T00:00:00`, tz).toISOString())
    .eq("clinic_services.is_active", true)
    .order("slot_starts_at", { ascending: true })
    .limit(500);
  if (params.serviceCode) query = query.eq("clinic_services.code", params.serviceCode);
  const { data, error } = await query;
  if (error) throw error;

  const slots: PublicSlot[] = [];
  for (const row of data ?? []) {
    const svc = row.clinic_services;
    const local = clinicLocalParts(new Date(row.slot_starts_at), tz);
    if (local.date !== params.date) continue;
    if (!isWithinClinicHours(local.time, hoursByDay.get(local.weekday))) continue;
    const remaining = row.capacity_total - row.capacity_reserved;
    if (remaining <= 0) continue;
    slots.push({
      id: row.id,
      serviceId: row.service_id,
      serviceCode: svc.code,
      serviceName: svc.name,
      startsAt: row.slot_starts_at,
      endsAt: row.slot_ends_at,
      remaining,
    });
  }
  return slots;
}

export async function listActiveServices() {
  const service = createServiceClient();
  const { data, error } = await service
    .from("clinic_services")
    .select("id, code, name, default_duration_minutes, requires_doctor")
    .eq("is_active", true)
    .order("name");
  if (error) throw error;
  return data ?? [];
}

/** Advisory availability for the authenticated patient's previous doctor on the selected day. */
export async function withPreviousDoctorAvailability(slots: PublicSlot[], doctorId: string | null) {
  if (!slots.length) return [];
  if (!doctorId) return slots.map((slot) => ({ ...slot, previousDoctorAvailable: false }));
  const service = createServiceClient();
  const first = slots[0].startsAt;
  const last = slots.reduce((end, slot) => slot.endsAt > end ? slot.endsAt : end, first);
  const [doctor, windows, leave, bookings] = await Promise.all([
    service.from("staff_profiles").select("id").eq("id", doctorId).eq("role", "doctor").eq("is_active", true).maybeSingle(),
    service.from("doctor_availability").select("service_id,starts_at,ends_at,capacity_override")
      .eq("doctor_staff_id", doctorId).eq("is_active", true).lt("starts_at", last).gt("ends_at", first),
    service.from("doctor_unavailable_periods").select("starts_at,ends_at")
      .eq("doctor_staff_id", doctorId).lt("starts_at", last).gt("ends_at", first),
    service.from("appointments").select("capacity_slot_id,clinic_capacity_slots!inner(slot_starts_at)")
      .eq("preferred_doctor_staff_id", doctorId)
      .gte("clinic_capacity_slots.slot_starts_at", first).lt("clinic_capacity_slots.slot_starts_at", last)
      .not("status", "in", "(cancelled,no_show)"),
  ]);
  for (const result of [doctor, windows, leave, bookings]) if (result.error) throw result.error;
  const countBySlot = new Map<string, number>();
  for (const { capacity_slot_id } of bookings.data ?? []) {
    countBySlot.set(capacity_slot_id, (countBySlot.get(capacity_slot_id) ?? 0) + 1);
  }
  return slots.map((slot) => {
    const start = Date.parse(slot.startsAt);
    const end = Date.parse(slot.endsAt);
    const matching = (windows.data ?? []).filter((window) =>
      (!window.service_id || window.service_id === slot.serviceId) &&
      Date.parse(window.starts_at) <= start && Date.parse(window.ends_at) >= end);
    const capacity = matching.length ? Math.max(...matching.map((window) => window.capacity_override ?? 0)) || 1 : 0;
    const unavailable = (leave.data ?? []).some((period) => Date.parse(period.starts_at) < end && Date.parse(period.ends_at) > start);
    return { ...slot, previousDoctorAvailable: Boolean(doctor.data && !unavailable && (countBySlot.get(slot.id) ?? 0) < capacity) };
  });
}
