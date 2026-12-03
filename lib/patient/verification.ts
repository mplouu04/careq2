import { getClinicPublicInfo } from "@/lib/clinic-public";
import { createClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/service";
import { canUseLocalMailpit, sendViaMailpit } from "@/lib/email/mailpit";
import { getPublicSupabaseEnv } from "@/lib/supabase/public-env";
import {
  generateToken,
  hashChallenge,
  hashToken,
  normalizeEmail,
} from "@/lib/patient/crypto";

const CODE_TTL_MS = 10 * 60 * 1000;
const PROOF_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_WINDOW_MS = 60 * 1000;

export type GenericResult =
  | { ok: true }
  | { ok: false; error: string; status: number };

async function deliverCode(email: string, code: string): Promise<GenericResult> {
  const clinic = await getClinicPublicInfo();
  const sent = await sendViaMailpit({
    to: email,
    subject: `Your CareQ verification code for ${clinic.name}`,
    text: `Your verification code for ${clinic.name} is ${code}. It expires in 10 minutes.`,
  });
  if (!sent.ok) {
    return { ok: false, error: "Unable to send verification email.", status: 503 };
  }
  return { ok: true };
}

function createOtpClient() {
  const { url, anonKey } = getPublicSupabaseEnv();
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Prove control of an email address — does not claim a patient record. */
export async function requestEmailVerification(emailRaw: string): Promise<GenericResult> {
  const email = normalizeEmail(emailRaw);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address.", status: 400 };
  }

  const service = createServiceClient();
  const { data: staff, error: staffError } = await service.from("staff_profiles")
    .select("id").eq("email", email).limit(1).maybeSingle();
  if (staffError) return { ok: false, error: "Unable to start verification.", status: 503 };
  if (staff) return { ok: true };

  const since = new Date(Date.now() - RESEND_WINDOW_MS).toISOString();
  const { count, error: countError } = await service
    .from("patient_verification_sessions")
    .select("id", { count: "exact", head: true })
    .eq("purpose", "patient_portal")
    .eq("email", email)
    .gte("created_at", since);
  if (countError) return { ok: false, error: "Unable to start verification.", status: 503 };

  if ((count ?? 0) >= 1) {
    // Generic success to avoid timing/enumeration signals on resend spam.
    return { ok: true };
  }

  let localCode: string | undefined;
  if (canUseLocalMailpit()) {
    const { data: issued, error: issueError } = await service.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    localCode = issued?.properties?.email_otp;
    if (issueError || !issued.user || !localCode || !/^\d{6}$/.test(localCode)) {
      return { ok: false, error: "Unable to start verification.", status: 503 };
    }
    const { data: staffLink, error: staffLinkError } = await service.from("staff_profiles")
      .select("id").eq("auth_user_id", issued.user.id).maybeSingle();
    if (staffLinkError) return { ok: false, error: "Unable to start verification.", status: 503 };
    if (staffLink) return { ok: true };
  }
  const challengeHash = hashChallenge(localCode ?? generateToken(), email);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();

  const { error: replaceError } = await service
    .from("patient_verification_sessions")
    .update({ consumed_at: new Date().toISOString() })
    .eq("purpose", "patient_portal")
    .eq("email", email)
    .is("consumed_at", null);
  if (replaceError) return { ok: false, error: "Unable to start verification.", status: 503 };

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

  if (localCode) return deliverCode(email, localCode);
  const { error: sendError } = await createOtpClient().auth.signInWithOtp({ email });
  if (sendError) return { ok: false, error: "Unable to send verification email.", status: 503 };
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
    .select("id, attempt_count, max_attempts, challenge_hash")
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

  const localDelivery = canUseLocalMailpit();
  if (localDelivery && challengeHash !== session.challenge_hash) {
    await service.rpc("bump_patient_verification_attempt", { p_id: session.id });
    return { ok: false, error: "Invalid or expired code.", status: 400 };
  }

  const auth = createOtpClient();
  const { data: verified, error: verifyError } = await auth.auth.verifyOtp({
    email,
    token: code,
    type: "email",
  });
  if (verifyError || !verified.session || !verified.user || normalizeEmail(verified.user.email ?? "") !== email) {
    await service.rpc("bump_patient_verification_attempt", { p_id: session.id });
    return { ok: false, error: "Invalid or expired code.", status: 400 };
  }
  const { error: revokeError } = await service.auth.admin.signOut(verified.session.access_token, "local");
  if (revokeError) return { ok: false, error: "Unable to verify.", status: 503 };
  const { data: staffLink, error: staffLinkError } = await service.from("staff_profiles")
    .select("id").eq("auth_user_id", verified.user.id).maybeSingle();
  if (staffLinkError) return { ok: false, error: "Unable to verify.", status: 503 };
  if (staffLink) return { ok: false, error: "Invalid or expired code.", status: 400 };
  const { data: consumed, error: consumeError } = await service.rpc(
    "consume_patient_verification",
    { p_id: session.id, p_challenge_hash: session.challenge_hash }
  );
  if (consumeError || consumed !== true) {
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
