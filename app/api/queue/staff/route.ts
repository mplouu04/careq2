import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { CLINICAL_ROLES } from "@/lib/auth/permissions";
import { listDoctorQueueToday } from "@/lib/visits/doctor-queue";
import {
  callNextTicket,
  listStaffQueueToday,
  progressTicket,
} from "@/lib/visits/queue-board";
import type { QueueTicketStatus } from "@/types/database";

export const dynamic = "force-dynamic";

const ProgressSchema = z.object({
  action: z.enum(["progress", "call_next"]),
  ticketId: z.string().uuid().optional(),
  expectedStatus: z
    .enum([
      "waiting",
      "called",
      "with_nurse",
      "ready_for_doctor",
      "with_doctor",
      "completed",
      "cancelled",
      "no_show",
    ])
    .optional(),
  nextStatus: z
    .enum([
      "waiting",
      "called",
      "with_nurse",
      "ready_for_doctor",
      "with_doctor",
      "completed",
      "cancelled",
      "no_show",
    ])
    .optional(),
  roomId: z.string().uuid().optional().nullable(),
  serviceId: z.string().uuid().optional().nullable(),
});

/** CF-03 staff queue board (queue_tickets + visits). */
export async function GET() {
  const auth = await requireStaff(["admin", "receptionist", "nurse", "doctor"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const tickets = auth.session.staff.role === "doctor"
    ? await listDoctorQueueToday(auth.session.staff.id)
    : await listStaffQueueToday();
  return NextResponse.json({ tickets });
}

export async function POST(request: Request) {
  const auth = await requireStaff([...CLINICAL_ROLES]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = ProgressSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (parsed.data.action === "call_next") {
    const result = await callNextTicket(auth.session, {
      roomId: parsed.data.roomId,
      serviceId: parsed.data.serviceId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true, ticketId: result.ticketId });
  }

  if (!parsed.data.ticketId || !parsed.data.expectedStatus || !parsed.data.nextStatus) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await progressTicket(auth.session, {
    ticketId: parsed.data.ticketId,
    expectedStatus: parsed.data.expectedStatus as QueueTicketStatus,
    nextStatus: parsed.data.nextStatus as QueueTicketStatus,
    roomId: parsed.data.roomId,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true });
}
