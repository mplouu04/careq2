import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { transitionQueueTicketAuthorized } from "@/lib/services/queue-transition.service";
import { CLINICAL_ROLES } from "@/lib/auth/permissions";

const TransitionSchema = z.object({
  ticketId: z.string().uuid(),
  expectedStatus: z.enum([
    "waiting",
    "called",
    "with_nurse",
    "with_doctor",
    "completed",
    "cancelled",
    "no_show",
  ]),
  nextStatus: z.enum([
    "waiting",
    "called",
    "with_nurse",
    "with_doctor",
    "completed",
    "cancelled",
    "no_show",
  ]),
  roomId: z.string().uuid().optional().nullable(),
  preferredDoctorId: z.string().uuid().optional().nullable(),
  allowedRoomIds: z.array(z.string().uuid()).optional().nullable(),
});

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

  if (body && typeof body === "object" && "staffId" in body && (body as { staffId?: unknown }).staffId != null) {
    return NextResponse.json({ error: "staffId is not accepted" }, { status: 400 });
  }

  const parsed = TransitionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await transitionQueueTicketAuthorized(auth.session, {
    ticketId: parsed.data.ticketId,
    expectedStatus: parsed.data.expectedStatus,
    nextStatus: parsed.data.nextStatus,
    roomId: parsed.data.roomId,
    preferredDoctorId: parsed.data.preferredDoctorId,
    allowedRoomIds: parsed.data.allowedRoomIds,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}
