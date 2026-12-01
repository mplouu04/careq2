import { getClinicPublicInfo } from "@/lib/clinic-public";
import { createServiceClient } from "@/lib/supabase/service";
import { sendViaMailpit } from "@/lib/email/mailpit";
import { getEnvSafe } from "@/lib/env";
import { isLocalCareqCleanSupabase } from "@/lib/supabase/public-env";
import {
  generateNumericCode,
  generateToken,
  hashChallenge,
  hashToken,
  normalizeEmail,
} from "@/lib/patient/crypto";
import { sendEmailVerificationCode } from "@/lib/email";

const CODE_TTL_MS = 10 * 60 * 1000;
const PROOF_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_WINDOW_MS = 60 * 1000;

export type GenericResult =
  | { ok: true }
  | { ok: false; error: string; status: number };

async function deliverCode(email: string, code: string): Promise<GenericResult> {
  const clinic = await getClinicPublicInfo();
  if (isLocalCareqCleanSupabase()) {
    const local = await sendViaMailpit({
      to: email,
      subject: `Your CareQ verification code for ${clinic.name}`,
      text: `Your verification code for ${clinic.name} is ${code}. It expires in 10 minutes.`,
    });
    if (local.ok) return { ok: true };
    return { ok: false, error: "Unable to send verification email.", status: 503 };
  }

  const env = getEnvSafe();
  if (!env?.RESEND_API_KEY || !env?.RESEND_FROM_EMAIL) {
    return { ok: false, error: "Email verification is not configured.", status: 503 };
  }

  const sent = await sendEmailVerificationCode({
    to: email,
    code,
    clinicName: clinic.name,
    clinicEmail: clinic.email,
  });
  if (!sent.ok) {
    return { ok: false, error: "Unable to send verification email.", status: 503 };
  }
  return { ok: true };
}

/** Prove control of an email address — does not claim a patient record. */
export async function requestEmailVerification(emailRaw: string): Promise<GenericResult> {
  const email = normalizeEmail(emailRaw);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address.", status: 400 };
  }

  const service = createServiceClient();
  const since = new Date(Date.now() - RESEND_WINDOW_MS).toISOString();
  const { count } = await service
    .from("patient_verification_sessions")
    .select("id", { count: "exact", head: true })
    .eq("purpose", "patient_portal")
    .eq("email", email)
    .gte("created_at", since);

  if ((count ?? 0) >= 1) {
    // Generic success to avoid timing/enumeration signals on resend spam.
    return { ok: true };
  }

  const code = generateNumericCode();
  const challengeHash = hashChallenge(code, email);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();

  await service
    .from("patient_verification_sessions")
    .update({ consumed_at: new Date().toISOString() })
    .eq("purpose", "patient_portal")
    .eq("email", email)
    .is("consumed_at", null);

  const { error } = await service.from("patient_verification_sessions").insert({
    channel: "email",
    purpose: "patient_portal",
    challenge_hash: challengeHash,
    attempt_count: 0,
    max_attempts: MAX_ATTEMPTS,
    expires_at: expiresAt,
    patient_id: null,
    email,
  });

  if (error) {
    return { ok: false, error: "Unable to start verification.", status: 500 };
  }

  const delivered = await deliverCode(email, code);
  if (!delivered.ok) return delivered;
  return { ok: true };
}

export async function confirmEmailVerification(
  emailRaw: string,
  codeRaw: string
): Promise<
  | { ok: true; proofToken: string }
  | { ok: false; error: string; status: number }
> {
  const email = normalizeEmail(emailRaw);
  const code = codeRaw.trim();
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: "Invalid or expired code.", status: 400 };
  }

  const service = createServiceClient();
  const challengeHash = hashChallenge(code, email);
  const nowIso = new Date().toISOString();

  const { data: session } = await service
    .from("patient_verification_sessions")
    .select("id, attempt_count, max_attempts")
    .eq("purpose", "patient_portal")
    .eq("email", email)
    .is("consumed_at", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!session) {
    return { ok: false, error: "Invalid or expired code.", status: 400 };
  }

  if (session.attempt_count >= session.max_attempts) {
    return { ok: false, error: "Invalid or expired code.", status: 400 };
  }

  const { data: consumed, error: consumeError } = await service.rpc(
    "consume_patient_verification",
    { p_id: session.id, p_challenge_hash: challengeHash }
  );

  if (consumeError || consumed !== true) {
    await service.rpc("bump_patient_verification_attempt", { p_id: session.id });
    return { ok: false, error: "Invalid or expired code.", status: 400 };
  }

  const proofToken = generateToken();
  const { error: proofError } = await service.from("patient_email_proofs").insert({
    email,
    token_hash: hashToken(proofToken),
    expires_at: new Date(Date.now() + PROOF_TTL_MS).toISOString(),
  });

  if (proofError) {
    return { ok: false, error: "Unable to verify.", status: 500 };
  }

  return { ok: true, proofToken };
}

export async function peekEmailProof(
  proofToken: string
): Promise<{ ok: true; email: string; id: string } | { ok: false }> {
  const service = createServiceClient();
  const { data: row } = await service
    .from("patient_email_proofs")
    .select("id, email, expires_at, consumed_at")
    .eq("token_hash", hashToken(proofToken))
    .maybeSingle();

  if (!row || row.consumed_at || row.expires_at <= new Date().toISOString()) {
    return { ok: false };
  }
  return { ok: true, email: normalizeEmail(row.email), id: row.id };
}

export async function consumeEmailProof(
  proofToken: string
): Promise<{ ok: true; email: string } | { ok: false }> {
  const peeked = await peekEmailProof(proofToken);
  if (!peeked.ok) return { ok: false };

  const service = createServiceClient();
  const now = new Date().toISOString();
  const { data: updated } = await service
    .from("patient_email_proofs")
    .update({ consumed_at: now })
    .eq("id", peeked.id)
    .is("consumed_at", null)
    .select("email")
    .maybeSingle();

  if (!updated) return { ok: false };
  return { ok: true, email: normalizeEmail(updated.email) };
}

export { MAX_ATTEMPTS, RESEND_WINDOW_MS };
