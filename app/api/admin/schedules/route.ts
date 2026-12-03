import { NextResponse } from "next/server";
import { z } from "zod";
import { fromZonedTime } from "date-fns-tz";
import { requireStaff } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/service";
import {
  listOperatingHours,
  upsertOperatingHours,
} from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

const pageSize = 20;
const pageNumber = z.coerce.number().int().min(1).max(1_000_000);

export async function GET(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const params = new URL(request.url).searchParams;
  if (params.get("view") === "hours") return NextResponse.json({ hours: await listOperatingHours() });
  const paging = z.object({
    windows: pageNumber, leave: pageNumber, slots: pageNumber,
    doctorId: z.string().uuid().optional(), scheduleDate: z.string().date().optional(),
  }).safeParse({
    windows: params.get("windows") ?? 1, leave: params.get("leave") ?? 1, slots: params.get("slots") ?? 1,
    doctorId: params.get("doctorId") ?? undefined, scheduleDate: params.get("scheduleDate") ?? undefined,
  });
  if (!paging.success) return NextResponse.json({ error: "Invalid inventory page." }, { status: 400 });
  const offset = (page: number) => (page - 1) * pageSize;
  const { windows, leave: leavePage, slots: slotsPage, doctorId, scheduleDate } = paging.data;
  const client = createServiceClient();
  const now = new Date().toISOString();
  const settings = client.from("clinic_booking_settings").select("timezone").eq("id", 1).single();
  const bookingSettings = await settings;
  if (bookingSettings.error) return NextResponse.json({ error: "Unable to load scheduling configuration." }, { status: 500 });
  const timezone = bookingSettings.data.timezone;
  let workingWindows = client.from("doctor_availability")
    .select("id,starts_at,ends_at,capacity_override,staff_profiles(first_name,last_name),clinic_services(name),rooms(display_name)")
    .eq("is_active", true).gt("starts_at", now);
  if (doctorId) workingWindows = workingWindows.eq("doctor_staff_id", doctorId);
  if (scheduleDate) {
    const nextDate = new Date(`${scheduleDate}T00:00:00Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    const from = fromZonedTime(`${scheduleDate}T00:00:00`, timezone).toISOString();
    const to = fromZonedTime(`${nextDate.toISOString().slice(0, 10)}T00:00:00`, timezone).toISOString();
    workingWindows = workingWindows.lt("starts_at", to).gt("ends_at", from);
  }
  const [hours, availability, doctors, services, slots, leave] = await Promise.all([
    listOperatingHours(),
    workingWindows.order("starts_at").order("id")
      .range(offset(windows), offset(windows) + pageSize),
    client.from("staff_profiles").select("id,first_name,last_name,is_active").eq("role", "doctor").order("last_name"),
    client.from("clinic_services").select("id,name,default_duration_minutes").eq("is_active", true).order("name"),
    client.from("clinic_capacity_slots").select("id,service_id,slot_starts_at,slot_ends_at,capacity_total,capacity_reserved,clinic_services(name)")
      .gt("slot_starts_at", now).order("slot_starts_at").order("id")
      .range(offset(slotsPage), offset(slotsPage) + pageSize),
    client.from("doctor_unavailable_periods").select("id,doctor_staff_id,starts_at,ends_at,staff_profiles(first_name,last_name)")
      .gt("ends_at", now).order("starts_at").order("id")
      .range(offset(leavePage), offset(leavePage) + pageSize),
  ]);
  if ([availability, doctors, services, slots, leave].some((result) => result.error)) {
    return NextResponse.json({ error: "Unable to load scheduling configuration." }, { status: 500 });
  }
  return NextResponse.json({
    hours, doctors: doctors.data?.filter((doctor) => doctor.is_active), scheduleDoctors: doctors.data, services: services.data, timezone,
    availability: availability.data?.slice(0, pageSize).map((row) => ({
      id: row.id, startsAt: row.starts_at, endsAt: row.ends_at,
      doctorName: row.staff_profiles ? `${row.staff_profiles.first_name} ${row.staff_profiles.last_name}` : "Doctor",
      serviceName: row.clinic_services?.name ?? null, roomName: row.rooms?.display_name ?? null, capacity: row.capacity_override,
    })),
    slots: slots.data?.slice(0, pageSize), leave: leave.data?.slice(0, pageSize),
    hasMore: { windows: (availability.data?.length ?? 0) > pageSize, slots: (slots.data?.length ?? 0) > pageSize,
      leave: (leave.data?.length ?? 0) > pageSize },
  });
}

const id = z.string().uuid();
const date = z.string().date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const timestamp = z.string().refine((value) => date.safeParse(value.slice(0, 10)).success
  && value[10] === "T" && clock.safeParse(value.slice(11)).success, "Enter a date and time.");
const capacity = z.number().int().positive().max(2147483647);
const inventory = z.discriminatedUnion("action", [
  z.object({ action: z.literal("availability_add"), doctorId: id, from: date, through: date,
    opens: clock, closes: clock, weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
  z.object({ action: z.literal("availability_remove"), id }),
  z.object({ action: z.literal("leave_add"), doctorId: id, starts: timestamp, ends: timestamp }),
  z.object({ action: z.literal("leave_remove"), id }),
  z.object({ action: z.literal("slot_add"), serviceId: id, starts: timestamp, capacity }),
  z.object({ action: z.literal("slot_capacity"), id, capacity }),
  z.object({ action: z.literal("slot_remove"), id }),
]);

const inventoryErrors: Record<string, string> = {
  doctor_window_overlap: "A proposed window overlaps an active schedule for this doctor. No windows were added.",
  doctor_booking_conflict: "This change overlaps existing doctor bookings. Resolve them through Appointments before retrying.",
  capacity_conflict: "The slot is no longer editable, or existing reservations prevent this change.",
  doctor_ineligible: "Choose an active doctor.",
  invalid_window: "Enter a valid time range. Recurring hours can cover up to 366 days.",
  no_future_windows: "No new future windows match those dates and working days.",
  not_future: "Only future entries can be changed.",
  service_unavailable: "Choose an active service.",
  outside_operating_hours: "The entire slot must fit within operating hours.",
  slot_overlap: "This time overlaps a slot for the same service.",
};

export async function PATCH(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const change = inventory.safeParse(await request.json().catch(() => null));
  if (!change.success) return NextResponse.json({ error: "Complete all required fields with valid values." }, { status: 400 });
  const { error } = await createServiceClient().rpc("manage_booking_inventory", {
    p_actor: auth.session.staff.id, p_change: change.data,
  });
  if (!error) return NextResponse.json({ ok: true });
  const message = inventoryErrors[error.message];
  return NextResponse.json({ error: message ?? "Unable to save the scheduling change." }, { status: message ? 409 : 500 });
}

const Schema = z.object({
  hours: z.array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      opens_local: z.string().regex(/^\d{2}:\d{2}$/),
      closes_local: z.string().regex(/^\d{2}:\d{2}$/),
      is_closed: z.boolean(),
    })
  ),
});

export async function POST(request: Request) {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await upsertOperatingHours(parsed.data.hours, {
    userId: auth.session.staff.id,
    ip: getClientIp(request),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
