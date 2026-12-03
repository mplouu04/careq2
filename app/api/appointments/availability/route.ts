import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  listActiveServices,
  listAvailableDates,
  listAvailableSlots,
  withPreviousDoctorAvailability,
} from "@/lib/appointments/availability";
import { getPatientSession } from "@/lib/patient/session";
import { getPreviousConsultingDoctor } from "@/lib/visits/queue-board";

export const dynamic = "force-dynamic";
const response = { headers: { "Cache-Control": "private, no-store" } };

const QuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  serviceCode: z.string().max(32).optional(),
});

/** Public clinic-first availability (no private staff/patient fields). */
export async function GET(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("appointment_availability", ip, 60, 60, true);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const url = new URL(request.url);
  const parsed = QuerySchema.safeParse({
    date: url.searchParams.get("date") ?? undefined,
    serviceCode: url.searchParams.get("serviceCode") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (url.searchParams.get("services") === "1") {
    const services = await listActiveServices();
    return NextResponse.json({
      services: services.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        durationMinutes: s.default_duration_minutes,
      })),
    }, response);
  }

  if (parsed.data.date) {
    const slots = await listAvailableSlots({
      date: parsed.data.date,
      serviceCode: parsed.data.serviceCode,
    });
    if (url.searchParams.get("previousDoctor") === "1") {
      const session = await getPatientSession();
      if (!session) return NextResponse.json({ error: "Unauthorized" }, { ...response, status: 401 });
      const doctorId = await getPreviousConsultingDoctor(session.patient.id);
      return NextResponse.json({ date: parsed.data.date, slots: await withPreviousDoctorAvailability(slots, doctorId) }, response);
    }
    return NextResponse.json({ date: parsed.data.date, slots }, response);
  }

  const dates = await listAvailableDates(parsed.data.serviceCode);
  return NextResponse.json({ dates }, response);
}
