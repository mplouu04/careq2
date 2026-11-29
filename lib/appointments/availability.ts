import { createServiceClient } from "@/lib/supabase/service";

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

function localParts(iso: string, tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: weekdayMap[get("weekday")] ?? 0,
    time: `${get("hour")}:${get("minute")}`,
  };
}

function withinHours(
  time: string,
  hours: { opens_local: string; closes_local: string; is_closed: boolean } | undefined
) {
  if (!hours || hours.is_closed) return false;
  const t = time.length === 5 ? `${time}:00` : time;
  const open = hours.opens_local.length === 5 ? `${hours.opens_local}:00` : hours.opens_local;
  const close = hours.closes_local.length === 5 ? `${hours.closes_local}:00` : hours.closes_local;
  return t >= open && t < close;
}

/** Public availability — no private staff or patient fields. */
export async function listAvailableDates(serviceCode?: string): Promise<PublicDateSummary[]> {
  const service = createServiceClient();
  const [{ data: settings }, { data: hoursRows }] = await Promise.all([
    service
      .from("clinic_booking_settings")
      .select("timezone, min_lead_minutes, max_advance_days")
      .eq("id", 1)
      .maybeSingle(),
    service.from("clinic_operating_hours").select("weekday, opens_local, closes_local, is_closed"),
  ]);

  const tz = settings?.timezone ?? "Asia/Manila";
  const lead = settings?.min_lead_minutes ?? 30;
  const maxDays = settings?.max_advance_days ?? 30;
  const minStart = new Date(Date.now() + lead * 60_000).toISOString();
  const hoursByDay = new Map((hoursRows ?? []).map((h) => [h.weekday, h]));

  let q = service
    .from("clinic_capacity_slots")
    .select("slot_starts_at, capacity_total, capacity_reserved, service_id, clinic_services!inner(code)")
    .gt("slot_starts_at", minStart);

  if (serviceCode) {
    q = q.eq("clinic_services.code", serviceCode);
  }

  const { data } = await q.limit(500);
  const byDate = new Map<string, boolean>();
  const todayLocal = localParts(new Date().toISOString(), tz).date;

  for (const row of data ?? []) {
    const remaining = row.capacity_total - row.capacity_reserved;
    if (remaining <= 0) continue;
    const local = localParts(row.slot_starts_at, tz);
    if (!withinHours(local.time, hoursByDay.get(local.weekday))) continue;
    const maxDate = new Date(`${todayLocal}T00:00:00Z`);
    maxDate.setUTCDate(maxDate.getUTCDate() + maxDays);
    if (local.date > maxDate.toISOString().slice(0, 10)) continue;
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
  const [{ data: settings }, { data: hoursRows }] = await Promise.all([
    service.from("clinic_booking_settings").select("timezone, min_lead_minutes").eq("id", 1).maybeSingle(),
    service.from("clinic_operating_hours").select("weekday, opens_local, closes_local, is_closed"),
  ]);
  const tz = settings?.timezone ?? "Asia/Manila";
  const lead = settings?.min_lead_minutes ?? 30;
  const minStart = new Date(Date.now() + lead * 60_000).toISOString();
  const hoursByDay = new Map((hoursRows ?? []).map((h) => [h.weekday, h]));

  const { data } = await service
    .from("clinic_capacity_slots")
    .select(
      "id, slot_starts_at, slot_ends_at, capacity_total, capacity_reserved, service_id, clinic_services!inner(id, code, name, is_active)"
    )
    .gt("slot_starts_at", minStart)
    .eq("clinic_services.is_active", true)
    .order("slot_starts_at", { ascending: true })
    .limit(500);

  const slots: PublicSlot[] = [];
  for (const row of data ?? []) {
    const svc = row.clinic_services as unknown as {
      id: string;
      code: string;
      name: string;
      is_active: boolean;
    };
    if (params.serviceCode && svc.code !== params.serviceCode) continue;
    const local = localParts(row.slot_starts_at, tz);
    if (local.date !== params.date) continue;
    if (!withinHours(local.time, hoursByDay.get(local.weekday))) continue;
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
  const { data } = await service
    .from("clinic_services")
    .select("id, code, name, default_duration_minutes, requires_doctor")
    .eq("is_active", true)
    .order("name");
  return data ?? [];
}
