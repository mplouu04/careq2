import { createServiceClient } from "@/lib/supabase/service";
import { logAudit } from "@/lib/audit";
import { sanitize } from "@/lib/utils";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export async function listClinicServices() {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("clinic_services")
    .select("id, code, name, default_duration_minutes, requires_doctor, is_active")
    .order("name");
  if (error) throw error;
  return data ?? [];
}

export async function upsertClinicService(
  input: {
    id?: string;
    code: string;
    name: string;
    defaultDurationMinutes: number;
    requiresDoctor?: boolean;
    isActive?: boolean;
  },
  audit: { userId: string; ip: string }
) {
  const supabase = createServiceClient();
  const row = {
    code: sanitize(input.code, 40).toUpperCase(),
    name: sanitize(input.name, 120),
    default_duration_minutes: input.defaultDurationMinutes,
    requires_doctor: input.requiresDoctor ?? false,
    is_active: input.isActive ?? true,
    updated_at: new Date().toISOString(),
  };
  if (input.id) {
    const { error } = await supabase.from("clinic_services").update(row).eq("id", input.id);
    if (error) return { ok: false as const, error: error.message, status: 400 as const };
    void logAudit({
      userId: audit.userId,
      action: "clinic_service_update",
      tableName: "clinic_services",
      recordId: input.id,
      ipAddress: audit.ip,
      newValues: row,
    });
    return { ok: true as const, id: input.id };
  }
  const { data, error } = await supabase.from("clinic_services").insert(row).select("id").single();
  if (error || !data) return { ok: false as const, error: error?.message ?? "Insert failed", status: 400 as const };
  void logAudit({
    userId: audit.userId,
    action: "clinic_service_create",
    tableName: "clinic_services",
    recordId: data.id,
    ipAddress: audit.ip,
    newValues: row,
  });
  return { ok: true as const, id: data.id };
}

export async function listRooms() {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("rooms")
    .select("id, room_code, display_name, is_active")
    .order("display_name");
  if (error) throw error;
  return data ?? [];
}

export async function upsertRoom(
  input: {
    id?: string;
    roomCode: string;
    displayName: string;
    isActive?: boolean;
  },
  audit: { userId: string; ip: string }
) {
  const supabase = createServiceClient();
  const row = {
    room_code: sanitize(input.roomCode, 40).toUpperCase(),
    display_name: sanitize(input.displayName, 120),
    is_active: input.isActive ?? true,
    updated_at: new Date().toISOString(),
  };
  if (input.id) {
    const { error } = await supabase.from("rooms").update(row).eq("id", input.id);
    if (error) return { ok: false as const, error: error.message, status: 400 as const };
    void logAudit({
      userId: audit.userId,
      action: "room_update",
      tableName: "rooms",
      recordId: input.id,
      ipAddress: audit.ip,
      newValues: row,
    });
    return { ok: true as const, id: input.id };
  }
  const { data, error } = await supabase.from("rooms").insert(row).select("id").single();
  if (error || !data) return { ok: false as const, error: error?.message ?? "Insert failed", status: 400 as const };
  void logAudit({
    userId: audit.userId,
    action: "room_create",
    tableName: "rooms",
    recordId: data.id,
    ipAddress: audit.ip,
    newValues: row,
  });
  return { ok: true as const, id: data.id };
}

export async function getBookingSettings() {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("clinic_booking_settings")
    .select("id, timezone, auto_confirm_ordinary, min_lead_minutes, max_advance_days, updated_at")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateBookingSettings(
  input: {
    timezone?: string;
    autoConfirmOrdinary?: boolean;
    minLeadMinutes?: number;
    maxAdvanceDays?: number;
  },
  audit: { userId: string; ip: string }
) {
  const supabase = createServiceClient();
  const patch = {
    updated_at: new Date().toISOString(),
    ...(input.timezone != null ? { timezone: sanitize(input.timezone, 64) } : {}),
    ...(input.autoConfirmOrdinary != null
      ? { auto_confirm_ordinary: input.autoConfirmOrdinary }
      : {}),
    ...(input.minLeadMinutes != null ? { min_lead_minutes: input.minLeadMinutes } : {}),
    ...(input.maxAdvanceDays != null ? { max_advance_days: input.maxAdvanceDays } : {}),
  };

  const { error } = await supabase.from("clinic_booking_settings").update(patch).eq("id", 1);
  if (error) return { ok: false as const, error: error.message, status: 400 as const };
  void logAudit({
    userId: audit.userId,
    action: "booking_settings_update",
    tableName: "clinic_booking_settings",
    recordId: null,
    ipAddress: audit.ip,
    newValues: patch,
  });
  return { ok: true as const };
}

export async function listOperatingHours() {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("clinic_operating_hours")
    .select("weekday, opens_local, closes_local, is_closed")
    .order("weekday");
  if (error) throw error;
  const byDay = new Map((data ?? []).map((r) => [r.weekday, r]));
  return DAY_NAMES.map((day_name, weekday) => {
    const row = byDay.get(weekday);
    return {
      weekday,
      day_name,
      opens_local: row?.opens_local?.slice(0, 5) ?? "",
      closes_local: row?.closes_local?.slice(0, 5) ?? "",
      is_closed: row?.is_closed ?? false,
    };
  });
}

export async function upsertOperatingHours(
  days: Array<{
    weekday: number;
    opens_local: string;
    closes_local: string;
    is_closed: boolean;
  }>,
  audit: { userId: string; ip: string }
) {
  if (days.some(({ weekday }) => !Number.isInteger(weekday) || weekday < 0 || weekday > 6)) {
    return { ok: false as const, error: "Invalid weekday", status: 400 as const };
  }
  if (new Set(days.map(({ weekday }) => weekday)).size !== days.length) {
    return { ok: false as const, error: "Duplicate weekday", status: 400 as const };
  }
  if (days.length === 0) return { ok: true as const };
  const supabase = createServiceClient();
  const { error } = await supabase.from("clinic_operating_hours").upsert(days, {
    onConflict: "weekday",
  });
  if (error) return { ok: false as const, error: error.message, status: 400 as const };
  void logAudit({
    userId: audit.userId,
    action: "operating_hours_update",
    tableName: "clinic_operating_hours",
    recordId: null,
    ipAddress: audit.ip,
    newValues: { days },
  });
  return { ok: true as const };
}

export async function listDoctorAvailability(limit = 40) {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("doctor_availability")
    .select("id, doctor_staff_id, service_id, room_id, starts_at, ends_at, is_active")
    .order("starts_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const rows = data ?? [];
  if (rows.length === 0) return [];

  const doctorIds = Array.from(new Set(rows.map((r) => r.doctor_staff_id)));
  const serviceIds = Array.from(
    new Set(rows.map((r) => r.service_id).filter((id): id is string => Boolean(id)))
  );
  const roomIds = Array.from(
    new Set(rows.map((r) => r.room_id).filter((id): id is string => Boolean(id)))
  );

  const [doctors, services, rooms] = await Promise.all([
    supabase.from("staff_profiles").select("id, first_name, last_name").in("id", doctorIds),
    serviceIds.length
      ? supabase.from("clinic_services").select("id, name").in("id", serviceIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    roomIds.length
      ? supabase.from("rooms").select("id, display_name").in("id", roomIds)
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string }> }),
  ]);

  const doctorMap = new Map((doctors.data ?? []).map((d) => [d.id, d]));
  const serviceMap = new Map((services.data ?? []).map((s) => [s.id, s.name]));
  const roomMap = new Map((rooms.data ?? []).map((r) => [r.id, r.display_name]));

  return rows.map((row) => {
    const doc = doctorMap.get(row.doctor_staff_id);
    return {
      id: row.id,
      doctorStaffId: row.doctor_staff_id,
      doctorName: doc ? `${doc.first_name} ${doc.last_name}` : "Doctor",
      serviceName: row.service_id ? serviceMap.get(row.service_id) ?? null : null,
      roomName: row.room_id ? roomMap.get(row.room_id) ?? null : null,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      isActive: row.is_active,
    };
  });
}

export async function listAuditEvents(limit = 50) {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("audit_events")
    .select("id, action, entity_table, entity_id, created_at, actor_staff_id")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const rows = data ?? [];
  const actorIds = Array.from(
    new Set(rows.map((r) => r.actor_staff_id).filter((id): id is string => Boolean(id)))
  );
  const actors =
    actorIds.length === 0
      ? []
      : (
          await supabase
            .from("staff_profiles")
            .select("id, first_name, last_name, email")
            .in("id", actorIds)
        ).data ?? [];
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  return rows.map((row) => {
    const actor = row.actor_staff_id ? actorMap.get(row.actor_staff_id) : null;
    return {
      id: row.id,
      action: row.action,
      entityTable: row.entity_table,
      entityId: row.entity_id,
      createdAt: row.created_at,
      actorName: actor ? `${actor.first_name} ${actor.last_name}` : "System",
      actorEmail: actor?.email ?? null,
    };
  });
}

export async function adminOverviewCounts() {
  const supabase = createServiceClient();
  const [staff, services, rooms, tickets] = await Promise.all([
    supabase.from("staff_profiles").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("clinic_services").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("rooms").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase
      .from("queue_tickets")
      .select("id", { count: "exact", head: true })
      .not("status", "in", "(completed,cancelled,no_show)"),
  ]);
  return {
    activeStaff: staff.count ?? 0,
    activeServices: services.count ?? 0,
    activeRooms: rooms.count ?? 0,
    activeTickets: tickets.count ?? 0,
  };
}
