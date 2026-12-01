import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { getPatientSession } from "@/lib/patient/session";
import { assertPatientMutationOrigin, patientCorsHeaders } from "@/lib/patient/csrf";
import {
  confirmArrival,
  listOpenArrivalSignals,
  signalPatientArrival,
} from "@/lib/visits/arrival";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Desk: list unconsumed patient arrival signals. */
export async function GET() {
  const auth = await requireStaff(["receptionist"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const signals = await listOpenArrivalSignals();
  return NextResponse.json({ signals });
}

function jsonCors(request: Request, body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  for (const [k, v] of Object.entries(patientCorsHeaders(request))) headers.set(k, v);
  return NextResponse.json(body, { ...init, headers });
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: patientCorsHeaders(request) });
}

const StaffConfirmSchema = z.object({
  action: z.literal("confirm"),
  patientId: z.string().uuid(),
  appointmentId: z.string().uuid().optional().nullable(),
  serviceId: z.string().uuid().optional().nullable(),
  assignedDoctorStaffId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

const PatientSignalSchema = z.object({
  action: z.literal("signal"),
  appointmentId: z.string().uuid().optional().nullable(),
  note: z.string().max(200).optional().nullable(),
});

/** Staff confirms physical arrival, or patient signals without creating a visit. */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("visit_arrival", ip, 30, 60, true);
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
      ? String((body as { action?: string }).action)
      : "confirm";

  if (action === "signal") {
    if (!assertPatientMutationOrigin(request)) {
      return jsonCors(request, { error: "Forbidden" }, { status: 403 });
    }
    const session = await getPatientSession();
    if (!session) {
      return jsonCors(request, { error: "Unauthorized" }, { status: 401 });
    }
    const parsed = PatientSignalSchema.safeParse(body);
    if (!parsed.success) {
      return jsonCors(request, { error: "Invalid request" }, { status: 400 });
    }
    const result = await signalPatientArrival({
      patientId: session.patient.id,
      appointmentId: parsed.data.appointmentId,
      note: parsed.data.note,
    });
    if (!result.ok) {
      return jsonCors(request, { error: result.error }, { status: result.status });
    }
    return jsonCors(request, {
      ok: true,
      signalId: result.signalId,
      createsVisit: false,
      createsTicket: false,
    });
  }

  const parsed = StaffConfirmSchema.safeParse({ ...(body as object), action: "confirm" });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const auth = await requireStaff(["receptionist"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!parsed.data.appointmentId && !parsed.data.serviceId) {
    return NextResponse.json(
      { error: "Walk-in arrival requires a service." },
      { status: 400 }
    );
  }

  const result = await confirmArrival({
    staff: auth.session,
    patientId: parsed.data.patientId,
    appointmentId: parsed.data.appointmentId,
    serviceId: parsed.data.serviceId,
    assignedDoctorStaffId: parsed.data.assignedDoctorStaffId,
    idempotencyKey: parsed.data.idempotencyKey,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    ok: true,
    visitId: result.visitId,
    ticketId: result.ticketId,
    ticketCode: result.ticketCode,
    sequenceNo: result.sequenceNo,
  });
}
