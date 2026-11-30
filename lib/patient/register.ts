import { createServiceClient } from "@/lib/supabase/service";
import { normalizeEmail } from "@/lib/patient/crypto";
import { consumeEmailProof, peekEmailProof } from "@/lib/patient/verification";
import { issuePatientPortalToken } from "@/lib/patient/session";
import type { StaffSession } from "@/lib/auth/staff";
import { hasRole } from "@/lib/auth/permissions";

export type RegisterPatientInput = {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  phoneE164?: string | null;
  sex?: string | null;
};

/** Self-serve registration after email proof. Never claims an existing email-linked patient. */
export async function registerPatientWithEmailProof(
  proofToken: string,
  input: RegisterPatientInput
): Promise<
  | { ok: true; patientId: string; sessionToken: string }
  | { ok: false; error: string; status: number }
> {
  const peeked = await peekEmailProof(proofToken);
  if (!peeked.ok) {
    return { ok: false, error: "Verification expired. Request a new code.", status: 401 };
  }

  const service = createServiceClient();
  const email = peeked.email;

  const { data: existing } = await service
    .from("patients")
    .select("id")
    .ilike("email", email)
    .limit(1)
    .maybeSingle();

  if (existing) {
    // Enumeration-resistant: same message as expired proof for claim attempts.
    return { ok: false, error: "Unable to complete registration.", status: 409 };
  }

  const consumed = await consumeEmailProof(proofToken);
  if (!consumed.ok) {
    return { ok: false, error: "Verification expired. Request a new code.", status: 401 };
  }

  const { data: patient, error } = await service
    .from("patients")
    .insert({
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      date_of_birth: input.dateOfBirth,
      phone_e164: input.phoneE164?.trim() || null,
      sex: input.sex?.trim() || null,
      email: normalizeEmail(consumed.email),
      email_verified_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !patient) {
    return { ok: false, error: "Unable to complete registration.", status: 500 };
  }

  const sessionToken = await issuePatientPortalToken(patient.id);
  return { ok: true, patientId: patient.id, sessionToken };
}

/**
 * Open a portal session when the verified email already belongs to a linked patient.
 * Does not create or merge records.
 */
export async function openSessionForVerifiedEmail(
  proofToken: string
): Promise<
  | { ok: true; patientId: string; sessionToken: string }
  | { ok: false; error: string; status: number }
> {
  // Peek first so a missing profile does not burn the proof needed for registration.
  const peeked = await peekEmailProof(proofToken);
  if (!peeked.ok) {
    return { ok: false, error: "Verification expired. Request a new code.", status: 401 };
  }

  const service = createServiceClient();
  const { data: patient } = await service
    .from("patients")
    .select("id, email_verified_at, email_linked_by_staff_id")
    .ilike("email", peeked.email)
    .maybeSingle();

  if (!patient) {
    return {
      ok: false,
      error: "No linked patient record. Register or ask clinic staff for help.",
      status: 404,
    };
  }

  // Existing email on file: require prior staff linkage or prior verification.
  if (!patient.email_verified_at && !patient.email_linked_by_staff_id) {
    return { ok: false, error: "Unable to sign in with this email.", status: 403 };
  }

  const consumed = await consumeEmailProof(proofToken);
  if (!consumed.ok) {
    return { ok: false, error: "Verification expired. Request a new code.", status: 401 };
  }

  await service
    .from("patients")
    .update({ email_verified_at: new Date().toISOString() })
    .eq("id", patient.id);

  const sessionToken = await issuePatientPortalToken(patient.id);
  return { ok: true, patientId: patient.id, sessionToken };
}

const REGISTRATION_ROLES = ["admin", "receptionist"] as const;

/** Staff-assisted patient create. Email optional; no Auth account required. */
export async function staffRegisterPatient(
  session: StaffSession,
  input: RegisterPatientInput & { email?: string | null }
): Promise<
  | { ok: true; patientId: string }
  | { ok: false; error: string; status: number }
> {
  if (!hasRole(session, REGISTRATION_ROLES)) {
    return { ok: false, error: "Forbidden", status: 403 };
  }

  const service = createServiceClient();
  const email = input.email ? normalizeEmail(input.email) : null;

  if (email) {
    const { data: existing } = await service
      .from("patients")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    if (existing) {
      return { ok: false, error: "A patient with this email already exists.", status: 409 };
    }
  }

  const { data: patient, error } = await service
    .from("patients")
    .insert({
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      date_of_birth: input.dateOfBirth,
      phone_e164: input.phoneE164?.trim() || null,
      sex: input.sex?.trim() || null,
      email,
      email_linked_by_staff_id: email ? session.staff.id : null,
    })
    .select("id")
    .single();

  if (error || !patient) {
    return { ok: false, error: "Unable to register patient.", status: 500 };
  }

  return { ok: true, patientId: patient.id };
}

/** Staff links an email to an existing patient (authorized enrollment). */
export async function staffLinkPatientEmail(
  session: StaffSession,
  patientId: string,
  emailRaw: string
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!hasRole(session, REGISTRATION_ROLES)) {
    return { ok: false, error: "Forbidden", status: 403 };
  }

  const email = normalizeEmail(emailRaw);
  const service = createServiceClient();

  const { data: patient } = await service
    .from("patients")
    .select("id, email, first_name, last_name, date_of_birth")
    .eq("id", patientId)
    .maybeSingle();
  if (!patient) {
    return { ok: false, error: "Patient not found.", status: 404 };
  }

  const { data: clash } = await service
    .from("patients")
    .select("id")
    .ilike("email", email)
    .neq("id", patientId)
    .maybeSingle();
  if (clash) {
    return { ok: false, error: "Email already linked to another patient.", status: 409 };
  }

  const previousEmail = patient.email ? normalizeEmail(patient.email) : null;
  const now = new Date().toISOString();

  // Reassignment: revoke portal sessions and outstanding proofs for old + new email.
  await service
    .from("patient_portal_sessions")
    .update({ revoked_at: now })
    .eq("patient_id", patientId)
    .is("revoked_at", null);

  if (previousEmail) {
    await service
      .from("patient_email_proofs")
      .update({ consumed_at: now })
      .eq("email", previousEmail)
      .is("consumed_at", null);
    await service
      .from("patient_verification_sessions")
      .update({ consumed_at: now })
      .eq("email", previousEmail)
      .is("consumed_at", null);
  }

  await service
    .from("patient_email_proofs")
    .update({ consumed_at: now })
    .eq("email", email)
    .is("consumed_at", null);
  await service
    .from("patient_verification_sessions")
    .update({ consumed_at: now })
    .eq("email", email)
    .is("consumed_at", null);

  const { data: updated, error } = await service
    .from("patients")
    .update({
      email,
      email_linked_by_staff_id: session.staff.id,
      email_verified_at: null,
    })
    .eq("id", patientId)
    .select("id")
    .maybeSingle();

  if (error || !updated) {
    return { ok: false, error: "Patient not found.", status: 404 };
  }

  await service.from("audit_events").insert({
    actor_staff_id: session.staff.id,
    action: "patient_email_link",
    entity_table: "patients",
    entity_id: patientId,
    before_data: { email: previousEmail },
    after_data: {
      email,
      email_linked_by_staff_id: session.staff.id,
      identity_verified: {
        staff_id: session.staff.id,
        staff_role: session.staff.role,
        patient_name: `${patient.first_name} ${patient.last_name}`,
        date_of_birth: patient.date_of_birth,
      },
    },
  });

  return { ok: true };
}
