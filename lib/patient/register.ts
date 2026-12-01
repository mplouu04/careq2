import { createServiceClient } from "@/lib/supabase/service";
import { generateToken, hashToken } from "@/lib/patient/crypto";
import type { StaffSession } from "@/lib/auth/staff";
import { hasRole } from "@/lib/auth/permissions";

export type RegisterPatientInput = {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  phoneE164?: string | null;
  sex?: string | null;
  patientNumber?: string | null;
};

const RECOVERY = "We couldn't complete online registration. Try your previous email or get help from reception.";
const POLICY_REQUIRED = "Reception email linkage is unavailable until the clinic approves its identity verification procedure.";

type Failure = { ok: false; error: string; status: number };

function details(input: RegisterPatientInput) {
  return {
    p_first_name: input.firstName,
    p_last_name: input.lastName,
    p_birth: input.dateOfBirth,
    p_phone: input.phoneE164 || undefined,
    p_sex: input.sex || undefined,
    p_patient_number: input.patientNumber || undefined,
  };
}

async function resolveVerifiedEmail(proof: string, input?: RegisterPatientInput): Promise<
  { ok: true; patientId: string; sessionToken: string } | Failure
> {
  const sessionToken = generateToken();
  const { data, error } = await createServiceClient().rpc("resolve_patient_identity", {
    ...(input ? details(input) : {}),
    p_open_only: !input,
    p_proof_hash: hashToken(proof),
    p_session_hash: hashToken(sessionToken),
  }).single();
  if (error?.code === "22007" || error?.code === "22008" || data?.outcome === "invalid") {
    return { ok: false, status: 400, error: "Enter a valid name and date of birth." };
  }
  if (error) return { ok: false, status: 500, error: "Unable to continue. Try again." };
  if (data?.outcome === "expired") {
    return { ok: false, status: 401, error: "Verification expired. Request a new code." };
  }
  if (data?.outcome === "ok" && data.patient_id) {
    return { ok: true, patientId: data.patient_id, sessionToken };
  }
  return { ok: false, status: input ? 409 : 404, error: RECOVERY };
}

export function registerPatientWithEmailProof(proof: string, input: RegisterPatientInput) {
  return resolveVerifiedEmail(proof, input);
}

export function openSessionForVerifiedEmail(proof: string) {
  return resolveVerifiedEmail(proof);
}

export async function staffRegisterPatient(
  session: StaffSession,
  input: RegisterPatientInput & { email?: string | null; reviewReason?: string; requestId?: string },
): Promise<{ ok: true; patientId: string } | Failure> {
  if (!hasRole(session, ["receptionist"])) return { ok: false, status: 403, error: "Forbidden" };
  if (input.email) return { ok: false, status: 409, error: POLICY_REQUIRED };

  const { data, error } = await createServiceClient().rpc("resolve_patient_identity", {
    ...details(input),
    p_staff_id: session.staff.id,
    p_review_reason: input.reviewReason,
    p_request_id: input.requestId,
  }).single();
  if (data?.outcome === "ok" && data.patient_id) return { ok: true, patientId: data.patient_id };
  if (data?.outcome === "forbidden") return { ok: false, status: 403, error: "Forbidden" };
  if (data?.outcome === "review") return { ok: false, status: 409, error: "Possible match. Review existing patients before creating a new record." };
  if (data?.outcome === "invalid" || error?.code === "22007" || error?.code === "22008") {
    return { ok: false, status: 400, error: "Enter a valid name and date of birth." };
  }
  return { ok: false, status: 500, error: "Unable to register patient." };
}

/** The clinic must approve its identity procedure before staff can link or replace email. */
export async function staffLinkPatientEmail(session: StaffSession): Promise<Failure> {
  if (!hasRole(session, ["receptionist"])) return { ok: false, status: 403, error: "Forbidden" };
  return { ok: false, status: 403, error: POLICY_REQUIRED };
}
