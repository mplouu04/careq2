import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  readEmailProofCookie,
  clearEmailProofCookie,
  setPatientSessionCookie,
} from "@/lib/patient/cookies";
import {
  openSessionForVerifiedEmail,
  registerPatientWithEmailProof,
} from "@/lib/patient/register";
import { assertPatientMutationOrigin, patientCorsHeaders } from "@/lib/patient/csrf";

function jsonWithCors(request: Request, body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  const cors = patientCorsHeaders(request);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return NextResponse.json(body, { ...init, headers });
}

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: patientCorsHeaders(request) });
}

const RegisterSchema = z.object({
  action: z.enum(["register", "open_session"]).default("register"),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  phoneE164: z.string().max(20).optional().nullable(),
  sex: z.string().max(20).optional().nullable(),
  patientNumber: z.string().trim().regex(/^P-\d+$/i).optional(),
});

export async function POST(request: Request) {
  if (!assertPatientMutationOrigin(request)) {
    return jsonWithCors(request, { error: "Forbidden" }, { status: 403 });
  }

  const ip = getClientIp(request);
  const allowed = await checkRateLimit("patient_register", ip, 8, 60, true);
  if (!allowed) {
    return jsonWithCors(request, { error: "Too many requests" }, { status: 429 });
  }

  const proof = await readEmailProofCookie();
  if (!proof) {
    return jsonWithCors(
      request,
      { error: "Verify your email before continuing." },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "Invalid request" }, { status: 400 });
  }

  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return jsonWithCors(request, { error: "Invalid request" }, { status: 400 });
  }

  if (parsed.data.action === "open_session") {
    const result = await openSessionForVerifiedEmail(proof);
    if (!result.ok) {
      if (result.status === 404) return jsonWithCors(request, { next: "details" });
      return jsonWithCors(request, { error: result.error }, { status: result.status });
    }
    await setPatientSessionCookie(result.sessionToken);
    await clearEmailProofCookie();
    return jsonWithCors(request, { ok: true });
  }

  if (!parsed.data.firstName || !parsed.data.lastName || !parsed.data.dateOfBirth) {
    return jsonWithCors(
      request,
      { error: "Name and date of birth are required." },
      { status: 400 }
    );
  }

  const result = await registerPatientWithEmailProof(proof, {
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    dateOfBirth: parsed.data.dateOfBirth,
    phoneE164: parsed.data.phoneE164,
    sex: parsed.data.sex,
    patientNumber: parsed.data.patientNumber,
  });

  if (!result.ok) {
    if (result.status === 409) return jsonWithCors(request, { next: "help" });
    return jsonWithCors(request, { error: result.error }, { status: result.status });
  }

  await setPatientSessionCookie(result.sessionToken);
  await clearEmailProofCookie();
  return jsonWithCors(request, { ok: true });
}
