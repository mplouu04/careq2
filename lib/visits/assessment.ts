import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import type { StaffSession } from "@/lib/auth/staff";
import { hasRole } from "@/lib/auth/permissions";
import type { Json } from "@/types/database";
import type { AssessmentPayload } from "@/lib/visits/assessment-fields";

const measurement = z
  .union([z.number(), z.string().trim().max(10)])
  .nullable()
  .optional()
  .transform((v) => (v === undefined || v === null || v === "" ? null : String(v)));
const text = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : null));

/** Blank = not taken (NULL). Ranges and BP pairing are enforced by the database. */
export const AssessmentFieldsSchema = z.object({
  chief_complaint: text(1000),
  bp_systolic_mmhg: measurement,
  bp_diastolic_mmhg: measurement,
  temperature_c: measurement,
  heart_rate_bpm: measurement,
  respiratory_rate_per_min: measurement,
  spo2_percent: measurement,
  weight_kg: measurement,
  height_cm: measurement,
  allergies_status: z.enum(["not_asked", "none_known", "reported"]).default("not_asked"),
  allergies_text: text(1000),
  observations: text(4000),
});

export type AssessmentFields = z.infer<typeof AssessmentFieldsSchema>;

const storedMeasurement = z.union([z.number(), z.string()]).nullable();
const clinicalValues = z.object({
  chief_complaint: z.string().nullable(),
  bp_systolic_mmhg: storedMeasurement,
  bp_diastolic_mmhg: storedMeasurement,
  temperature_c: storedMeasurement,
  heart_rate_bpm: storedMeasurement,
  respiratory_rate_per_min: storedMeasurement,
  spo2_percent: storedMeasurement,
  weight_kg: storedMeasurement,
  height_cm: storedMeasurement,
  bmi: storedMeasurement.optional(),
  allergies_status: z.enum(["not_asked", "none_known", "reported"]),
  allergies_text: z.string().nullable(),
  observations: z.string().nullable(),
}).passthrough();

const assessmentPayload = z.object({
  visit_id: z.string().uuid(),
  ticket_status: z.string(),
  can_edit: z.boolean(),
  can_correct: z.boolean(),
  assessment: clinicalValues.extend({
    id: z.string().uuid(),
    status: z.enum(["draft", "completed"]),
    created_at: z.string(),
    updated_at: z.string(),
    completed_at: z.string().nullable(),
    completed_by: z.string().nullable(),
    created_by: z.string().nullable(),
    completed_snapshot: clinicalValues.nullable(),
    correction_count: z.number(),
    last_corrected_at: z.string().nullable(),
    last_corrected_by: z.string().nullable(),
    last_correction_reason: z.string().nullable(),
  }).nullable(),
}).passthrough();

type Result<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

const CLINICAL = ["nurse", "doctor"] as const;

function mapError(message: string): { ok: false; error: string; status: number } {
  if (/assessment_forbidden|staff_inactive/.test(message)) {
    return { ok: false, error: "Forbidden", status: 403 };
  }
  if (/assessment_wrong_state|snapshot_immutable|provenance_immutable/.test(message)) {
    return { ok: false, error: "The assessment can't be changed at this stage.", status: 409 };
  }
  if (/chief_complaint_required/.test(message)) {
    return { ok: false, error: "Chief complaint is required to complete.", status: 422 };
  }
  if (/correction_reason_required/.test(message)) {
    return { ok: false, error: "A reason is required for corrections.", status: 422 };
  }
  if (/check constraint|invalid input syntax|out of range/i.test(message)) {
    return {
      ok: false,
      error: "Check the measurements: a value is outside the accepted range or incomplete.",
      status: 422,
    };
  }
  return { ok: false, error: "Unable to save the assessment.", status: 400 };
}

export async function getAssessment(staff: StaffSession, visitId: string): Promise<Result<AssessmentPayload>> {
  if (!hasRole(staff, CLINICAL)) return { ok: false, error: "Forbidden", status: 403 };
  const { data, error } = await createServiceClient().rpc("get_nursing_assessment", {
    p_staff_id: staff.staff.id,
    p_visit_id: visitId,
  });
  if (error) return mapError(error.message ?? "");
  const parsed = assessmentPayload.safeParse(data);
  if (!parsed.success || parsed.data.visit_id !== visitId.toLowerCase()) {
    return { ok: false, error: "Unable to load the assessment.", status: 500 };
  }
  return { ok: true, data: parsed.data };
}

export async function writeAssessment(
  staff: StaffSession,
  visitId: string,
  action: "draft" | "complete" | "correct",
  fields: AssessmentFields,
  reason?: string
): Promise<Result<string>> {
  if (!hasRole(staff, ["nurse"])) return { ok: false, error: "Forbidden", status: 403 };
  const service = createServiceClient();
  const args = { p_staff_id: staff.staff.id, p_visit_id: visitId, p_fields: fields as Json };
  const { data, error } =
    action === "draft"
      ? await service.rpc("save_nursing_assessment_draft", args)
      : action === "complete"
        ? await service.rpc("complete_nursing_assessment", args)
        : await service.rpc("correct_nursing_assessment", { ...args, p_reason: reason ?? "" });
  if (error) return mapError(error.message ?? "");
  return { ok: true, data: data as string };
}
