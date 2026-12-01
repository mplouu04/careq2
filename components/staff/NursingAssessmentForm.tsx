"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Loader2 } from "lucide-react";
import {
  CareqButton,
  ConfirmDialog,
  FormChoice,
  FormError,
  FormField,
  FormInput,
  FormTextarea,
} from "@/components/careq";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ALLERGY_LABEL,
  BODY,
  BP,
  MEASUREMENTS,
  notTaken,
  previewBmi,
  validateAssessment,
  type AllergiesStatus,
  type AssessmentFormErrors,
  type AssessmentFormValues,
  type AssessmentValues,
} from "@/lib/visits/assessment-fields";

type Form = AssessmentFormValues;
type Action = "draft" | "complete" | "correct";

function toForm(v: AssessmentValues | null): Form {
  const s = (x: unknown) => (x === null || x === undefined ? "" : String(x));
  return {
    chief_complaint: s(v?.chief_complaint),
    bp_systolic_mmhg: s(v?.bp_systolic_mmhg),
    bp_diastolic_mmhg: s(v?.bp_diastolic_mmhg),
    temperature_c: s(v?.temperature_c),
    heart_rate_bpm: s(v?.heart_rate_bpm),
    respiratory_rate_per_min: s(v?.respiratory_rate_per_min),
    spo2_percent: s(v?.spo2_percent),
    weight_kg: s(v?.weight_kg),
    height_cm: s(v?.height_cm),
    allergies_status: v?.allergies_status ?? "not_asked",
    allergies_text: s(v?.allergies_text),
    observations: s(v?.observations),
  };
}

const clock = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Measure({
  id,
  label,
  unit,
  step,
  min,
  max,
  integer,
  value,
  error,
  onChange,
  onBlur,
  className,
}: {
  id: string;
  label: string;
  unit: string;
  step: string;
  min: number;
  max: number;
  integer: boolean;
  value: string;
  error?: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  className?: string;
}) {
  return (
    <FormField
      id={id}
      label={label}
      error={error}
      className={cn(unit.includes("/") && "col-span-2 min-[440px]:col-span-1", className)}
    >
      {(control) => (
        <div className={cn("flex min-w-0 items-center rounded-md border border-input bg-card", error && "border-destructive")}>
          <FormInput
            {...control}
            aria-describedby={[`${id}-unit`, control["aria-describedby"]].filter(Boolean).join(" ")}
            type="number"
            inputMode={integer ? "numeric" : "decimal"}
            step={step}
            min={min}
            max={max}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            className="min-w-0 flex-1 border-0 bg-transparent px-3 tabular-nums"
          />
          <span
            id={`${id}-unit`}
            className="shrink-0 pr-3 text-body-sm text-muted-foreground"
          >
            {unit}
          </span>
        </div>
      )}
    </FormField>
  );
}

/**
 * Nurse assessment form. Blank measurements are saved as "not taken" (NULL); nothing is defaulted.
 * mode "edit": save draft / complete and hand off. mode "correct": audited correction with reason.
 * Errors show after a field is left or a save is attempted, never on first focus.
 */
export function NursingAssessmentForm({
  visitId,
  initial,
  mode,
  savedAt: initialSavedAt,
  onSaved,
  onDraftSaved,
  onCancel,
}: {
  visitId: string;
  initial: AssessmentValues | null;
  mode: "edit" | "correct";
  /** Last draft save, for the save-state line. */
  savedAt?: string | null;
  onSaved: (message: string) => void;
  onDraftSaved?: () => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [lastSaved, setLastSaved] = useState(() => JSON.stringify(toForm(initial)));
  const [savedAt, setSavedAt] = useState<string | null>(() =>
    initialSavedAt ? clock(new Date(initialSavedAt)) : null
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<string, boolean>>>({});
  const [attempt, setAttempt] = useState<Action | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (key: keyof Form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const touch = (key: string) => () => setTouched((t) => ({ ...t, [key]: true }));
  const bmi = previewBmi(form.weight_kg, form.height_cm);
  const fields = { ...form, allergies_text: form.allergies_status === "reported" ? form.allergies_text : "" };
  const dirty = JSON.stringify(form) !== lastSaved || (mode === "correct" && reason.trim() !== "");

  const errors = validateAssessment(form, attempt ?? (mode === "correct" ? "correct" : "draft"));
  const shown = (key: keyof AssessmentFormErrors) => (attempt || touched[key] ? errors[key] : undefined);
  const reasonError =
    mode === "correct" && (attempt || touched.reason) && !reason.trim() ? "Give a reason for the correction." : undefined;
  const invalidCount = attempt ? Object.keys(errors).length + (reasonError ? 1 : 0) : 0;
  const attention =
    invalidCount === 0 ? null : invalidCount === 1 ? "1 field needs attention." : `${invalidCount} fields need attention.`;

  /** Validates for `action`; on failure focuses the first invalid field (the status line announces the count). */
  function ready(action: Action) {
    const errs = validateAssessment(form, action);
    if (Object.keys(errs).length === 0 && (action !== "correct" || reason.trim())) {
      setAttempt(action);
      return true;
    }
    flushSync(() => setAttempt(action));
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return false;
  }

  async function send(action: Action) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/visits/${visitId}/assessment`, {
        method: action === "draft" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "draft" ? { fields } : { action, fields, reason: action === "correct" ? reason : undefined }
        ),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to save the assessment.");
        return;
      }
      if (action === "draft") {
        setLastSaved(JSON.stringify(form));
        setSavedAt(clock(new Date()));
        setAttempt(null);
        onDraftSaved?.();
      } else {
        onSaved(action === "complete" ? "Assessment completed. Patient is waiting for the doctor." : "Correction saved.");
      }
    } catch {
      setError("Unable to connect.");
    } finally {
      setBusy(false);
    }
  }

  const saveState = busy
    ? "Saving…"
    : dirty
      ? "Unsaved changes"
      : mode === "correct"
        ? "No changes yet"
        : savedAt
          ? `Draft saved ${savedAt}`
          : "Nothing saved yet";
  const missing = notTaken(form);

  return (
    <form
      ref={formRef}
      className="[&_input]:scroll-mb-28 [&_input]:scroll-mt-40 [&_textarea]:scroll-mb-28 [&_textarea]:scroll-mt-40"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === "correct") {
          if (ready("correct")) void send("correct");
        } else if (ready("complete")) setConfirmOpen(true);
      }}
    >
      {error && <FormError message={error} />}

      <div className="grid gap-8 rounded-lg border border-border bg-card p-4 md:p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-6">
          <FormField
            id="chiefComplaint"
            label="Chief complaint"
            required
            hint="In the patient's words where possible. Required to complete."
            error={shown("chief_complaint")}
          >
            {(control) => (
              <FormTextarea
                {...control}
                rows={2}
                maxLength={1000}
                value={form.chief_complaint}
                onChange={(e) => set("chief_complaint")(e.target.value)}
                onBlur={touch("chief_complaint")}
              />
            )}
          </FormField>

          <fieldset>
            <legend className="mb-1.5 text-label-md text-foreground">Allergies</legend>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:gap-x-6">
              {(Object.keys(ALLERGY_LABEL) as AllergiesStatus[]).map((k) => (
                <FormChoice
                  key={k}
                  type="radio"
                  name="allergies"
                  value={k}
                  checked={form.allergies_status === k}
                  onChange={() => setForm((f) => ({ ...f, allergies_status: k }))}
                  label={ALLERGY_LABEL[k]}
                />
              ))}
            </div>
            {form.allergies_status === "reported" && (
              <FormField id="allergiesText" label="Reported allergies" required error={shown("allergies_text")}>
                {(control) => (
                  <FormTextarea
                    {...control}
                    rows={2}
                    maxLength={1000}
                    value={form.allergies_text}
                    onChange={(e) => set("allergies_text")(e.target.value)}
                    onBlur={touch("allergies_text")}
                  />
                )}
              </FormField>
            )}
          </fieldset>

          <FormField id="observations" label="Nursing observations">
            {(control) => (
              <FormTextarea
                {...control}
                rows={3}
                maxLength={4000}
                value={form.observations}
                onChange={(e) => set("observations")(e.target.value)}
              />
            )}
          </FormField>

          {mode === "correct" && (
            <FormField
              id="correctionReason"
              label="Reason for correction"
              required
              hint="The original assessment is kept and shown to the doctor."
              error={reasonError}
            >
              {(control) => (
                <FormTextarea
                  {...control}
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  onBlur={touch("reason")}
                />
              )}
            </FormField>
          )}
        </div>

        <fieldset className="min-w-0">
          <legend className="text-title-md text-foreground">Vital signs and measurements</legend>
          <p className="mt-1 text-body-sm text-muted-foreground">Leave blank if not taken.</p>
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 xl:grid-cols-3">
            <fieldset className="col-span-2 min-w-0">
              <legend className="mb-1.5 text-label-md text-foreground">Blood pressure</legend>
              <div className="grid grid-cols-2 gap-4">
                <Measure
                  id="bpSystolic"
                  label="Systolic"
                  unit="mmHg"
                  step="1"
                  min={BP.systolic.min}
                  max={BP.systolic.max}
                  integer
                  value={form.bp_systolic_mmhg}
                  error={shown("bp_systolic_mmhg")}
                  onChange={set("bp_systolic_mmhg")}
                  onBlur={touch("bp_systolic_mmhg")}
                />
                <Measure
                  id="bpDiastolic"
                  label="Diastolic"
                  unit="mmHg"
                  step="1"
                  min={BP.diastolic.min}
                  max={BP.diastolic.max}
                  integer
                  value={form.bp_diastolic_mmhg}
                  error={shown("bp_diastolic_mmhg")}
                  onChange={set("bp_diastolic_mmhg")}
                  onBlur={touch("bp_diastolic_mmhg")}
                />
              </div>
            </fieldset>
            {[...MEASUREMENTS, ...BODY].map((m) => (
              <Measure
                key={m.key}
                id={m.key}
                label={m.label}
                unit={m.unit}
                step={m.step}
                min={m.min}
                max={m.max}
                integer={m.integer}
                value={form[m.key]}
                error={shown(m.key)}
                onChange={set(m.key)}
                onBlur={touch(m.key)}
                // Match the blood pressure legend and its margin when Temperature sits beside it.
                className={m.key === "temperature_c" ? "xl:pt-[calc(0.875rem*1.25+0.375rem)]" : undefined}
              />
            ))}
            <div>
              <p id="bmi-label" className="mb-1.5 text-label-md text-foreground">
                BMI
              </p>
              <output
                aria-labelledby="bmi-label"
                className="flex h-12 items-center rounded-md bg-muted px-4 text-body-md tabular-nums text-foreground"
              >
                {bmi ?? <span className="text-body-sm text-muted-foreground">Needs weight and height</span>}
              </output>
            </div>
          </div>
        </fieldset>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background px-4 py-3 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <p role="status" className="text-body-sm text-muted-foreground">
          {attention ? <span className="text-destructive">{attention}</span> : saveState}
        </p>
        <div className="flex flex-wrap gap-2">
          {mode === "correct" ? (
            <>
              {onCancel && (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              )}
              <CareqButton type="submit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                Save correction
              </CareqButton>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (ready("draft")) void send("draft");
                }}
              >
                Save draft
              </Button>
              <CareqButton type="submit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                Complete assessment
              </CareqButton>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Complete assessment?"
        description="The assessment is locked (corrections stay audited) and the patient moves to Waiting for doctor."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              Keep editing
            </Button>
            <CareqButton
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmOpen(false);
                void send("complete");
              }}
            >
              Confirm and send to doctor
            </CareqButton>
          </>
        }
      >
        <div className="text-body-sm text-foreground">
          {missing.length === 0 ? (
            <p>All measurements recorded.</p>
          ) : (
            <>
              <p>Not taken:</p>
              <ul className="mt-1 list-disc pl-5">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </>
          )}
          {form.allergies_status === "not_asked" && <p className="mt-2">Allergies were not asked.</p>}
        </div>
      </ConfirmDialog>
    </form>
  );
}
