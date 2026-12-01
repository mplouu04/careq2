import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { CareqCard, PageHeader } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";

export default async function ConsultationQueuePage() {
  const session = await getStaffSession();
  if (!session) redirect("/login");
  if (session.staff.role !== "doctor") redirect("/dashboard");

  return (
    <>
      <PageHeader title="Consultation queue" subtitle="Patients eligible for your care today." />
      <CareqCard className="p-4 md:p-5">
        <StaffQueueBoard role="doctor" statuses={["waiting", "called", "ready_for_doctor", "with_doctor"]} />
      </CareqCard>
    </>
  );
}
