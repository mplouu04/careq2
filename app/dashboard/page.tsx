import { getStaffSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { CareqCard, PageHeader } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";
import { ReceptionOverview } from "@/components/staff/ReceptionOverview";
import { NurseStation } from "@/components/staff/NurseStation";
import { DoctorStation } from "@/components/staff/DoctorStation";
import { listStaffQueueToday } from "@/lib/visits/queue-board";

export default async function DashboardPage() {
  const session = await getStaffSession();
  if (!session) redirect("/login");
  const { id, role, first_name } = session.staff;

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

  if (role === "doctor") return (
    <>
      <PageHeader title="Doctor station" subtitle="Review the current patient and manage today’s consultations." />
      <DoctorStation />
    </>
  );
  return (
    <>
      <PageHeader
        title="Operations queue"
        subtitle="Read-only view of today's queue. Registration, booking, arrival confirmation and clinical transitions are not admin actions."
      />
      <CareqCard className="p-4 md:p-5">
        <StaffQueueBoard role={role} />
      </CareqCard>
    </>
  );
}
