import { NextResponse } from "next/server";
import { getPatientSession, revokePatientSession } from "@/lib/patient/session";
import { assertPatientMutationOrigin, patientCorsHeaders } from "@/lib/patient/csrf";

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

export async function GET(request: Request) {
  const session = await getPatientSession();
  if (!session) {
    return jsonWithCors(request, { error: "Unauthorized" }, { status: 401 });
  }
  return jsonWithCors(request, {
    patient: {
      id: session.patient.id,
      firstName: session.patient.first_name,
      lastName: session.patient.last_name,
      email: session.patient.email,
      phone: session.patient.phone_e164,
      dateOfBirth: session.patient.date_of_birth,
    },
  });
}

export async function DELETE(request: Request) {
  if (!assertPatientMutationOrigin(request)) {
    return jsonWithCors(request, { error: "Forbidden" }, { status: 403 });
  }
  await revokePatientSession();
  return jsonWithCors(request, { ok: true });
}
