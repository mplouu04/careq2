import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { getClientIp } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/service";
import {
  listDoctorAvailability,
  listOperatingHours,
  upsertOperatingHours,
} from "@/lib/admin/clinic-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireStaff(["admin"]);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const client = createServiceClient();
  const now = new Date().toISOString();
  const [hours, availability, doctors, services, slots, leave, settings] = await Promise.all([
    listOperatingHours(),
    listDoctorAvailability(),
    client.from("staff_profiles").select("id,first_name,last_name").eq("role", "doctor").eq("is_active", true).order("last_name"),
    client.from("clinic_services").select("id,name,default_duration_minutes").eq("is_active", true).order("name"),
    client.from("clinic_capacity_slots").select("id,service_id,slot_starts_at,slot_ends_at,capacity_total,capacity_reserved,clinic_services(name)")
      .gt("slot_starts_at", now).order("slot_starts_at").limit(100),
    client.from("doctor_unavailable_periods").select("id,doctor_staff_id,starts_at,ends_at,staff_profiles(first_name,last_name)")
      .gt("ends_at", now).order("starts_at").limit(100),
    client.from("clinic_booking_settings").select("timezone").eq("id", 1).single(),
  ]);
  if ([doctors, services, slots, leave, settings].some((result) => result.error)) {
    return NextResponse.json({ error: "Unable to load scheduling configuration." }, { status: 500 });
  }
  return NextResponse.json({ hours, availability, doctors: doctors.data, services: services.data,
    slots: slots.data, leave: leave.data, timezone: settings.data?.timezone });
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
