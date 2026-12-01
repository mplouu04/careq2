import { getStaffSession } from "@/lib/auth";
import { CareqCard, PageHeader } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";
import { ReceptionOverview } from "@/components/staff/ReceptionOverview";
import { NurseStation } from "@/components/staff/NurseStation";
import { listStaffQueueToday } from "@/lib/visits/queue-board";

export default async function DashboardPage() {
  const session = await getStaffSession();
  const { id, role, first_name } = session!.staff;

  if (role === "receptionist") return <ReceptionOverview firstName={first_name} />;

  if (role === "nurse") {
    // shortcut: counted at page load; it refreshes on the next navigation back to the station.
    const assessedToday = (await listStaffQueueToday({ assessedBy: id })).length;
    return (
      <>
        <PageHeader title="Nurse station" subtitle="Assess the patient with you, then hand off to the doctor." />
        <NurseStation staffId={id} assessedToday={assessedToday} />
      </>
    );
  }

  const doctor = role === "doctor";
  return (
    <>
      <PageHeader
        title={doctor ? "Consultation" : "Operations queue"}
        subtitle={
          doctor
            ? "Accept eligible patients, progress the consult, and complete the visit. Preferential doctor requests never override clinical assignment rules."
            : "Read-only view of today's queue. Registration, booking, arrival confirmation and clinical transitions are not admin actions."
        }
      />
      <CareqCard className="p-4 md:p-5">
        <StaffQueueBoard role={role} />
      </CareqCard>
    </>
  );
}
