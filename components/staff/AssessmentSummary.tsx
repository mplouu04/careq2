import { StatusBadge } from "@/components/careq";
import {
  ALLERGY_LABEL,
  BODY,
  MEASUREMENTS,
  type AssessmentRecord,
  type AssessmentValues,
} from "@/lib/visits/assessment-fields";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";

const shown = (v: unknown, unit: string) =>
  v === null || v === undefined || v === "" ? (
    <span className="text-muted-foreground">Not taken</span>
  ) : (
    <>
      <span className="tabular-nums">{String(v)}</span> <span className="text-muted-foreground">{unit}</span>
    </>
  );

function Values({ v }: { v: AssessmentValues }) {
  const rows: Array<[string, React.ReactNode]> = [
    [
      "Blood pressure",
      v.bp_systolic_mmhg === null || v.bp_systolic_mmhg === undefined
        ? shown(null, "")
        : shown(`${v.bp_systolic_mmhg}/${v.bp_diastolic_mmhg}`, "mmHg"),
    ],
    ...MEASUREMENTS.map((m) => [m.label, shown(v[m.key], m.unit)] as [string, React.ReactNode]),
    ...BODY.map((m) => [m.label, shown(v[m.key], m.unit)] as [string, React.ReactNode]),
    ["BMI", shown(v.bmi, "")],
  ];
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-5">
        <div>
          <h3 className="text-label-md text-muted-foreground">Chief complaint</h3>
          <p className="mt-1 whitespace-pre-wrap text-body-lg text-foreground">{v.chief_complaint ?? "—"}</p>
        </div>
        <div>
          <h3 className="text-label-md text-muted-foreground">Allergies</h3>
          <p className="mt-1 text-body-md text-foreground">
            {ALLERGY_LABEL[v.allergies_status]}
            {v.allergies_status === "reported" && v.allergies_text ? `: ${v.allergies_text}` : ""}
          </p>
        </div>
        <div>
          <h3 className="text-label-md text-muted-foreground">Nursing observations</h3>
          <p className="mt-1 whitespace-pre-wrap text-body-md text-foreground">
            {v.observations ?? <span className="text-muted-foreground">None recorded</span>}
          </p>
        </div>
      </div>
      <div>
        <h3 className="text-label-md text-muted-foreground">Vital signs and measurements</h3>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 xl:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-label-sm text-muted-foreground">{label}</dt>
              <dd className="text-body-md text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/** Read-only nursing assessment with provenance; the original completed values stay visible. */
export function AssessmentSummary({ a, action }: { a: AssessmentRecord; action?: React.ReactNode }) {
  const corrected = a.correction_count > 0;
  return (
    <article aria-labelledby="assessment-summary-heading" className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="assessment-summary-heading" className="text-headline-sm text-foreground">
              Assessment record
            </h2>
            <StatusBadge
              status={a.status === "completed" ? "confirmed" : "pending"}
              label={a.status === "completed" ? "Completed" : "Draft"}
            />
            {corrected && <StatusBadge status="no_show" label={`Corrected ×${a.correction_count}`} />}
          </div>
          <p className="mt-1 text-body-sm text-muted-foreground">
            {a.status === "completed"
              ? `Recorded by ${a.completed_by ?? "nurse"} at ${when(a.completed_at)}.`
              : `Draft started by ${a.created_by ?? "nurse"}, last saved ${when(a.updated_at)}.`}
            {corrected &&
              ` Last corrected by ${a.last_corrected_by ?? "nurse"} at ${when(a.last_corrected_at)}${
                a.last_correction_reason ? ` (reason: ${a.last_correction_reason})` : ""
              }.`}
          </p>
        </div>
        {action}
      </header>

      <Values v={a} />

      {corrected && a.completed_snapshot && (
        <details className="border-t border-border pt-4">
          <summary className="cursor-pointer text-body-md font-medium text-foreground">
            Original assessment as completed at {when(a.completed_at)}
          </summary>
          <div className="mt-4">
            <Values v={a.completed_snapshot} />
          </div>
        </details>
      )}
    </article>
  );
}
