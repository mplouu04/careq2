import { NextResponse } from "next/server";
import { withRateLimit } from "@/lib/api/with-auth";
import { requireStaff } from "@/lib/auth";
import { listStaffQueueToday } from "@/lib/visits/queue-board";
import { createServiceClient } from "@/lib/supabase/service";
import { unavailableLegacyResponse } from "@/lib/api/unavailable";

export const dynamic = "force-dynamic";

/**
 * GET /api/queue
 * Staff: CF-03 queue_tickets board.
 * Public ?ref=: ticket code lookup for the patient-facing ticket (no private fields).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const refRaw = searchParams.get("ref");

  if (refRaw) {
    return withRateLimit(
      "queue_status",
      () => publicTicketRefHandler(refRaw),
      { max: 60, windowSeconds: 60, failClosed: true }
    )(request);
  }

  const auth = await requireStaff(["admin", "receptionist", "nurse", "doctor"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const tickets = await listStaffQueueToday();
  return NextResponse.json({ tickets });
}

async function publicTicketRefHandler(refRaw: string) {
  const code = refRaw.trim().toUpperCase();
  if (!code) {
    return NextResponse.json({ error: "Missing ref" }, { status: 400 });
  }
  const service = createServiceClient();
  const clinicDay = new Date().toLocaleString("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).slice(0, 10);

  const { data } = await service
    .from("queue_tickets")
    .select("ticket_code, status, called_at, clinic_day")
    .eq("clinic_day", clinicDay)
    .eq("ticket_code", code)
    .maybeSingle();

  if (!data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({
    ticketCode: data.ticket_code,
    status: data.status,
    calledAt: data.called_at,
  });
}

/** Legacy POST board mutations removed — use /api/queue/staff and /api/queue/transition. */
export async function POST() {
  return unavailableLegacyResponse("Legacy queue board mutation");
}
