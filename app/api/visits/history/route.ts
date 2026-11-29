import { NextResponse } from "next/server";
import { getPatientSession } from "@/lib/patient/session";
import { patientCorsHeaders } from "@/lib/patient/csrf";
import {
  getPreviousConsultingDoctor,
  listCompletedVisitsForPatient,
} from "@/lib/visits/queue-board";

export const dynamic = "force-dynamic";

/** Patient-owned completed visit history + previous consulting doctor. */
export async function GET(request: Request) {
  const session = await getPatientSession();
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: patientCorsHeaders(request) }
    );
  }

  const history = await listCompletedVisitsForPatient(
    session.patient.id,
    session.patient.id
  );
  if (!history.ok) {
    return NextResponse.json(
      { error: history.error },
      { status: history.status, headers: patientCorsHeaders(request) }
    );
  }

  const previousDoctorId = await getPreviousConsultingDoctor(session.patient.id);
  return NextResponse.json(
    { visits: history.visits, previousConsultingDoctorId: previousDoctorId },
    { headers: patientCorsHeaders(request) }
  );
}
