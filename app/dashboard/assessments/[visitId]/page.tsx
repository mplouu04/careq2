import { notFound, redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { PageHeader, StatusBadge, type QueueStatusVariant } from "@/components/careq";
import { AssessmentWorkspace } from "@/components/staff/AssessmentWorkspace";
import { getAssessment } from "@/lib/visits/assessment";
import { createServiceClient } from "@/lib/supabase/service";

const STATUS: Record<string, { label: string; variant: QueueStatusVariant }> = {
  waiting: { label: "Waiting", variant: "waiting" },
  called: { label: "Called", variant: "called" },
  with_nurse: { label: "With nurse", variant: "in_service" },
  ready_for_doctor: { label: "Waiting for doctor", variant: "pending" },
  with_doctor: { label: "With doctor", variant: "in_service" },
  completed: { label: "Completed", variant: "completed" },
  no_show: { label: "No-show", variant: "no_show" },
  cancelled: { label: "Cancelled", variant: "cancelled" },
};

function ageYears(dob: string | null) {
  if (!dob) return null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const [y, m, d] = today.split("-").map(Number);
  const [by, bm, bd] = dob.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** Identity only (the same the queue board shows); clinical content loads through get_nursing_assessment. */
async function patientContext(visitId: string) {
  const { data } = await createServiceClient()
    .from("visits")
    .select("patients!inner(first_name, last_name, date_of_birth, sex), clinic_services(name), queue_tickets(ticket_code, status)")
    .eq("id", visitId)
    .maybeSingle();
  if (!data) return null;
  const row = data as unknown as {
    patients: { first_name: string; last_name: string; date_of_birth: string | null; sex: string | null };
    clinic_services: { name: string } | null;
    queue_tickets: { ticket_code: string; status: string } | null;
  };
  const ticket = row.queue_tickets;
  return {
    name: `${row.patients.first_name} ${row.patients.last_name}`,
    age: ageYears(row.patients.date_of_birth),
    sex: row.patients.sex,
    service: row.clinic_services?.name ?? "Visit",
    ticketCode: ticket?.ticket_code ?? null,
    status: ticket ? STATUS[ticket.status] : undefined,
  };
}

export default async function AssessmentPage({ params }: { params: { visitId: string } }) {
  const session = await getStaffSession();
  if (!session) redirect("/login");
  const role = session.staff.role;
  if (role === "admin") redirect("/admin");
  if (role !== "nurse" && role !== "doctor") redirect("/dashboard");
  if (!/^[0-9a-f-]{36}$/i.test(params.visitId)) notFound();

  const assessment = await getAssessment(session, params.visitId);
  if (!assessment.ok) notFound();

  const ctx = await patientContext(params.visitId);
  if (!ctx) notFound();

  return (
    <>
      <PageHeader
        title={role === "nurse" ? "Nursing assessment" : "Assessment review"}
        subtitle={
          role === "nurse"
            ? "Record what you measured. Leave anything not taken blank."
            : "Read-only nursing record for this visit. No automated interpretation is applied."
        }
        backHref="/dashboard"
        backLabel={role === "nurse" ? "Back to nurse station" : "Back to consultation"}
        className="mb-4"
      />
      <section
        aria-label="Patient"
        className="sticky top-14 z-20 -mx-4 mb-6 flex flex-wrap items-center gap-x-5 gap-y-1 border-y border-border bg-background px-4 py-2.5 md:top-0 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8"
      >
        {ctx.ticketCode && (
          <span className="text-title-md font-bold tabular-nums text-primary">{ctx.ticketCode}</span>
        )}
        <span className="text-title-md text-foreground">{ctx.name}</span>
        {(ctx.age !== null || ctx.sex) && (
          <span className="text-body-sm text-muted-foreground">
            {[ctx.age !== null ? `${ctx.age} y` : null, ctx.sex].filter(Boolean).join(", ")}
          </span>
        )}
        <span className="text-body-sm text-muted-foreground">{ctx.service}</span>
        {ctx.status && <StatusBadge status={ctx.status.variant} label={ctx.status.label} />}
      </section>
      <AssessmentWorkspace key={assessment.data.visit_id} initial={assessment.data} />
    </>
  );
}
