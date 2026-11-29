import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/service";
import { generateToken, hashToken } from "@/lib/patient/crypto";
import {
  clearPatientSessionCookie,
  readPatientSessionCookie,
  setPatientSessionCookie,
} from "@/lib/patient/cookies";

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export type PatientSession = {
  sessionId: string;
  patient: {
    id: string;
    first_name: string;
    last_name: string;
    email: string | null;
    phone_e164: string | null;
    date_of_birth: string;
  };
};

/** Creates a portal session row and returns the raw token (caller may set cookie). */
export async function issuePatientPortalToken(patientId: string): Promise<string> {
  const service = createServiceClient();
  const token = generateToken();
  const { error } = await service.from("patient_portal_sessions").insert({
    patient_id: patientId,
    token_hash: hashToken(token),
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });
  if (error) {
    throw new Error("Failed to create patient session");
  }
  return token;
}

export async function createPatientPortalSession(patientId: string): Promise<string> {
  const token = await issuePatientPortalToken(patientId);
  await setPatientSessionCookie(token);
  return token;
}

export const getPatientSession = cache(async (): Promise<PatientSession | null> => {
  const token = await readPatientSessionCookie();
  if (!token) return null;

  const service = createServiceClient();
  const now = new Date().toISOString();
  const { data: row } = await service
    .from("patient_portal_sessions")
    .select("id, patient_id, expires_at, revoked_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();

  if (!row || row.revoked_at || row.expires_at <= now) {
    return null;
  }

  const { data: patient } = await service
    .from("patients")
    .select("id, first_name, last_name, email, phone_e164, date_of_birth")
    .eq("id", row.patient_id)
    .maybeSingle();

  if (!patient) return null;

  return {
    sessionId: row.id,
    patient: {
      id: patient.id,
      first_name: patient.first_name,
      last_name: patient.last_name,
      email: patient.email,
      phone_e164: patient.phone_e164,
      date_of_birth: patient.date_of_birth,
    },
  };
});

export async function requirePatientSession() {
  const session = await getPatientSession();
  if (!session) {
    return { error: "Unauthorized", status: 401 as const };
  }
  return { session };
}

export async function revokePatientSession(): Promise<void> {
  const token = await readPatientSessionCookie();
  await clearPatientSessionCookie();
  if (!token) return;

  const service = createServiceClient();
  await service
    .from("patient_portal_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("token_hash", hashToken(token))
    .is("revoked_at", null);
}
