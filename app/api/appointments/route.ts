import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { getPatientSession } from "@/lib/patient/session";
import { assertPatientMutationOrigin, patientCorsHeaders } from "@/lib/patient/csrf";
import {
  bookAppointment,
  cancelAppointment,
  listClinicAppointments,
  listPatientAppointments,
  rescheduleAppointment,
} from "@/lib/appointments/booking";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function jsonWithCors(request: Request, body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  const cors = patientCorsHeaders(request);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return NextResponse.json(body, { ...init, headers });
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: patientCorsHeaders(request) });
}

const BookSchema = z.object({
  action: z.literal("book").default("book"),
  slotId: z.string().uuid(),
  serviceId: z.string().uuid(),
  patientId: z.string().uuid().optional(),
  preferredDoctorStaffId: z.string().uuid().optional().nullable(),
  followUpFromDoctorStaffId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

const CancelSchema = z.object({
  action: z.literal("cancel"),
  appointmentId: z.string().uuid(),
  note: z.string().max(200).optional().nullable(),
});

const RescheduleSchema = z.object({
  action: z.literal("reschedule"),
  appointmentId: z.string().uuid(),
  newSlotId: z.string().uuid(),
  preferredDoctorStaffId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

const RangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z
    .enum(["pending", "confirmed", "arrived", "in_service", "completed", "cancelled", "no_show"])
    .optional(),
});

/** Patient lists own appointments; staff lists for a patientId or a clinic date range. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const patientIdParam = url.searchParams.get("patientId");

  if (url.searchParams.has("from")) {
    const auth = await requireStaff(["receptionist"]);
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const parsed = RangeSchema.safeParse({
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to") ?? url.searchParams.get("from"),
      status: url.searchParams.get("status") || undefined,
    });
    if (!parsed.success || parsed.data.from > parsed.data.to) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const appointments = await listClinicAppointments(parsed.data);
    return NextResponse.json({ appointments });
  }

  if (patientIdParam) {
    const auth = await requireStaff(["receptionist"]);
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const appointments = await listPatientAppointments(patientIdParam);
    return NextResponse.json({ appointments });
  }

  const session = await getPatientSession();
  if (!session) {
    return jsonWithCors(request, { error: "Unauthorized" }, { status: 401 });
  }
  const appointments = await listPatientAppointments(session.patient.id);
  return jsonWithCors(request, { appointments });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("appointment_mutate", ip, 20, 60, true);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const action =
    body && typeof body === "object" && "action" in body
      ? String((body as { action?: string }).action ?? "book")
      : "book";

  if (action === "cancel") {
    const parsed = CancelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const staffAuth = await requireStaff(["receptionist"]);
    if (!("error" in staffAuth)) {
      const result = await cancelAppointment({
        appointmentId: parsed.data.appointmentId,
        staff: staffAuth.session,
        note: parsed.data.note,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json({ ok: true });
    }

    if (!assertPatientMutationOrigin(request)) {
      return jsonWithCors(request, { error: "Forbidden" }, { status: 403 });
    }
    const session = await getPatientSession();
    if (!session) {
      return jsonWithCors(request, { error: "Unauthorized" }, { status: 401 });
    }
    const result = await cancelAppointment({
      appointmentId: parsed.data.appointmentId,
      patientId: session.patient.id,
      note: parsed.data.note,
    });
    if (!result.ok) {
      return jsonWithCors(request, { error: result.error }, { status: result.status });
    }
    return jsonWithCors(request, { ok: true });
  }

  if (action === "reschedule") {
    const parsed = RescheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const staffAuth = await requireStaff(["receptionist"]);
    if (!("error" in staffAuth)) {
      const result = await rescheduleAppointment({
        appointmentId: parsed.data.appointmentId,
        newSlotId: parsed.data.newSlotId,
        staff: staffAuth.session,
        preferredDoctorStaffId: parsed.data.preferredDoctorStaffId,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json({ ok: true, appointmentId: result.appointmentId });
    }

    if (!assertPatientMutationOrigin(request)) {
      return jsonWithCors(request, { error: "Forbidden" }, { status: 403 });
    }
    const session = await getPatientSession();
    if (!session) {
      return jsonWithCors(request, { error: "Unauthorized" }, { status: 401 });
    }
    const result = await rescheduleAppointment({
      appointmentId: parsed.data.appointmentId,
      newSlotId: parsed.data.newSlotId,
      patientId: session.patient.id,
      preferredDoctorStaffId: parsed.data.preferredDoctorStaffId,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    if (!result.ok) {
      return jsonWithCors(request, { error: result.error }, { status: result.status });
    }
    return jsonWithCors(request, { ok: true, appointmentId: result.appointmentId });
  }

  const parsed = BookSchema.safeParse({ ...(body as object), action: "book" });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  // Staff-assisted booking
  if (parsed.data.patientId) {
    const auth = await requireStaff(["receptionist"]);
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const result = await bookAppointment({
      patientId: parsed.data.patientId,
      slotId: parsed.data.slotId,
      serviceId: parsed.data.serviceId,
      preferredDoctorStaffId: parsed.data.preferredDoctorStaffId,
      followUpFromDoctorStaffId: parsed.data.followUpFromDoctorStaffId,
      idempotencyKey: parsed.data.idempotencyKey,
      bookedByStaffId: auth.session.staff.id,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true, appointmentId: result.appointmentId });
  }

  // Patient self-booking
  if (!assertPatientMutationOrigin(request)) {
    return jsonWithCors(request, { error: "Forbidden" }, { status: 403 });
  }
  const session = await getPatientSession();
  if (!session) {
    return jsonWithCors(request, { error: "Unauthorized" }, { status: 401 });
  }

  if (parsed.data.preferredDoctorStaffId
    && parsed.data.preferredDoctorStaffId !== parsed.data.followUpFromDoctorStaffId) {
    return jsonWithCors(request, { error: "Doctor preference is available for previous-doctor follow-up." }, { status: 400 });
  }
  const result = await bookAppointment({
    patientId: session.patient.id,
    slotId: parsed.data.slotId,
    serviceId: parsed.data.serviceId,
    preferredDoctorStaffId: parsed.data.preferredDoctorStaffId,
    followUpFromDoctorStaffId: parsed.data.followUpFromDoctorStaffId,
    idempotencyKey: parsed.data.idempotencyKey,
  });
  if (!result.ok) {
    return jsonWithCors(request, { error: result.error }, { status: result.status });
  }
  return jsonWithCors(request, { ok: true, appointmentId: result.appointmentId });
}
