import { NextResponse } from "next/server";
import { getPatientSession } from "@/lib/patient/session";
import { patientCorsHeaders } from "@/lib/patient/csrf";
import { getPatientTrackPayload } from "@/lib/visits/tracking";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Authenticated patient queue tracking — never authorize by ticket code alone. */
export async function GET(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("patient_track", ip, 60, 60, true);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: patientCorsHeaders(request) }
    );
  }

  const session = await getPatientSession();
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: patientCorsHeaders(request) }
    );
  }

  const track = await getPatientTrackPayload(session.patient.id);
  if (!track) {
    return NextResponse.json(
      { empty: true, message: "No active visit today. Reception can help if you have arrived." },
      { headers: patientCorsHeaders(request) }
    );
  }

  return NextResponse.json(
    { empty: false, track },
    { headers: patientCorsHeaders(request) }
  );
}
