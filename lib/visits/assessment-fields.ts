/**
 * Client-safe field metadata for the nursing assessment (units are fixed metric).
 * min/max/integer mirror the CHECK constraints and column types in migration 1015.
 */
export const MEASUREMENTS = [
  { key: "temperature_c", label: "Temperature", unit: "°C", step: "0.1", min: 25, max: 45, integer: false },
  { key: "heart_rate_bpm", label: "Heart rate", unit: "beats/min", step: "1", min: 20, max: 300, integer: true },
  { key: "respiratory_rate_per_min", label: "Respiratory rate", unit: "breaths/min", step: "1", min: 4, max: 80, integer: true },
  { key: "spo2_percent", label: "Oxygen saturation", unit: "%", step: "1", min: 50, max: 100, integer: true },
] as const;

export const BODY = [
  { key: "weight_kg", label: "Weight", unit: "kg", step: "0.01", min: 0.5, max: 400, integer: false },
  { key: "height_cm", label: "Height", unit: "cm", step: "0.1", min: 30, max: 260, integer: false },
] as const;

export const BP = {
  systolic: { key: "bp_systolic_mmhg", min: 40, max: 300 },
  diastolic: { key: "bp_diastolic_mmhg", min: 20, max: 200 },
} as const;

export type AllergiesStatus = "not_asked" | "none_known" | "reported";

export const ALLERGY_LABEL: Record<AllergiesStatus, string> = {
  not_asked: "Not asked",
  none_known: "No known allergies",
  reported: "Allergies reported",
};

export type AssessmentValues = {
  chief_complaint: string | null;
  bp_systolic_mmhg: number | string | null;
  bp_diastolic_mmhg: number | string | null;
  temperature_c: number | string | null;
  heart_rate_bpm: number | string | null;
  respiratory_rate_per_min: number | string | null;
  spo2_percent: number | string | null;
  weight_kg: number | string | null;
  height_cm: number | string | null;
  bmi?: number | string | null;
  allergies_status: AllergiesStatus;
  allergies_text: string | null;
  observations: string | null;
};

export type AssessmentRecord = AssessmentValues & {
  id: string;
  status: "draft" | "completed";
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  completed_by: string | null;
  created_by: string | null;
  completed_snapshot: AssessmentValues | null;
  correction_count: number;
  last_corrected_at: string | null;
  last_corrected_by: string | null;
  last_correction_reason: string | null;
};

export type AssessmentPayload = {
  visit_id: string;
  ticket_status: string;
  can_edit: boolean;
  can_correct: boolean;
  assessment: AssessmentRecord | null;
};

/** Form state: every value as typed; blank means not taken. */
export type AssessmentFormValues = Record<
  Exclude<keyof AssessmentValues, "bmi" | "allergies_status">,
  string
> & { allergies_status: AllergiesStatus };

export type AssessmentFormErrors = Partial<Record<keyof AssessmentFormValues, string>>;

function rangeError(raw: string, min: number, max: number, integer: boolean, unit: string) {
  if (!raw.trim()) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return "Enter a number, or leave blank if not taken.";
  if (integer && !Number.isInteger(n)) return "Enter a whole number.";
  if (n < min || n > max) return `Enter ${min} to ${max}${unit ? ` ${unit}` : ""}, or leave blank if not taken.`;
  return undefined;
}

/**
 * Inline checks that mirror the database rules, so a save never fails on a constraint.
 * Ranges, BP pairing and allergy text apply to drafts too; the chief complaint only to completion.
 */
export function validateAssessment(
  f: AssessmentFormValues,
  action: "draft" | "complete" | "correct"
): AssessmentFormErrors {
  const errors: AssessmentFormErrors = {};
  if (action !== "draft" && !f.chief_complaint.trim()) {
    errors.chief_complaint = "Enter the chief complaint to complete the assessment.";
  }
  const sys = f.bp_systolic_mmhg.trim();
  const dia = f.bp_diastolic_mmhg.trim();
  errors.bp_systolic_mmhg = rangeError(sys, BP.systolic.min, BP.systolic.max, true, "mmHg");
  errors.bp_diastolic_mmhg = rangeError(dia, BP.diastolic.min, BP.diastolic.max, true, "mmHg");
  if (sys && !dia) errors.bp_diastolic_mmhg ??= "Enter both values, or leave both blank.";
  if (dia && !sys) errors.bp_systolic_mmhg ??= "Enter both values, or leave both blank.";
  if (!errors.bp_systolic_mmhg && !errors.bp_diastolic_mmhg && sys && dia && Number(sys) <= Number(dia)) {
    errors.bp_systolic_mmhg = "Systolic must be higher than diastolic.";
  }
  for (const m of [...MEASUREMENTS, ...BODY]) {
    errors[m.key] = rangeError(f[m.key], m.min, m.max, m.integer, m.unit);
  }
  if (f.allergies_status === "reported" && !f.allergies_text.trim()) {
    errors.allergies_text = "Describe the reported allergies.";
  }
  for (const k of Object.keys(errors) as Array<keyof AssessmentFormErrors>) {
    if (!errors[k]) delete errors[k];
  }
  return errors;
}

/** Measurements left blank, named for the completion confirmation. */
export function notTaken(f: AssessmentFormValues): string[] {
  return [
    ...(!f.bp_systolic_mmhg.trim() ? ["Blood pressure"] : []),
    ...[...MEASUREMENTS, ...BODY].filter((m) => !f[m.key].trim()).map((m) => m.label),
  ];
}

/** Display-only BMI preview; the stored value is computed by the database. */
export function previewBmi(weightKg: string, heightCm: string): string | null {
  const w = Number(weightKg);
  const h = Number(heightCm) / 100;
  if (!weightKg || !heightCm || !(w > 0) || !(h > 0)) return null;
  return (w / (h * h)).toFixed(1);
}
