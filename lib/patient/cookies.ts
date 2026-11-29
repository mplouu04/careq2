import { cookies } from "next/headers";
import { isProductionDeploy } from "@/lib/env";

export const EMAIL_PROOF_COOKIE = "careq_email_proof";
export const PATIENT_SESSION_COOKIE = "careq_patient_session";

const PROOF_MAX_AGE_SEC = 15 * 60;
const SESSION_MAX_AGE_SEC = 12 * 60 * 60;

function baseOptions(maxAge: number) {
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    secure: isProductionDeploy(),
    path: "/",
    maxAge,
  };
}

export async function setEmailProofCookie(token: string) {
  const jar = await cookies();
  jar.set(EMAIL_PROOF_COOKIE, token, baseOptions(PROOF_MAX_AGE_SEC));
}

export async function clearEmailProofCookie() {
  const jar = await cookies();
  jar.set(EMAIL_PROOF_COOKIE, "", { ...baseOptions(0), maxAge: 0 });
}

export async function setPatientSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(PATIENT_SESSION_COOKIE, token, baseOptions(SESSION_MAX_AGE_SEC));
}

export async function clearPatientSessionCookie() {
  const jar = await cookies();
  jar.set(PATIENT_SESSION_COOKIE, "", { ...baseOptions(0), maxAge: 0 });
}

export async function readEmailProofCookie(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(EMAIL_PROOF_COOKIE)?.value;
}

export async function readPatientSessionCookie(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(PATIENT_SESSION_COOKIE)?.value;
}
