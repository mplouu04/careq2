import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { CareqCard, PageHeader } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";

export default async function AssessmentQueuePage() {
  const session = await getStaffSession();
  if (!session) redirect("/login");
  if (session.staff.role !== "nurse") redirect(session.staff.role === "admin" ? "/admin" : "/dashboard");

  return (
    <>
      <PageHeader title="Assessment queue" subtitle="Everyone waiting for, called to, or with a nurse today." />
      <CareqCard className="p-4 md:p-5">
        <StaffQueueBoard role="nurse" statuses={["waiting", "called", "with_nurse"]} />
      </CareqCard>
    </>
  );
}
