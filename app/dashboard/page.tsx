import { getStaffSession } from "@/lib/auth";
import { CareqCard } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";
import { ReceptionArrival } from "@/components/staff/ReceptionArrival";

export default async function DashboardPage() {
  const session = await getStaffSession();
  const role = session!.staff.role;
  const desk = role === "admin" || role === "receptionist";

  return (
    <div className="space-y-10">
      {desk && (
        <section className="space-y-4">
          <div>
            <h1 className="text-headline-lg font-bold text-on-surface">Arrival</h1>
            <p className="text-body-md text-on-surface-variant mt-2">
              Confirm physical arrival after identity verification. Patient signals alone do not
              create visits or tickets.
            </p>
          </div>
          <CareqCard className="p-6 md:p-8 max-w-lg border-t-4 border-t-primary">
            <ReceptionArrival />
          </CareqCard>
        </section>
      )}

      <section className="space-y-4">
        <div>
          <h2 className="text-headline-lg font-bold text-on-surface">
            {desk ? "Today’s queue" : "Queue"}
          </h2>
          <p className="text-body-md text-on-surface-variant mt-2">
            Authorized transitions only. Admin cannot run clinical queue actions.
          </p>
        </div>
        <CareqCard className="p-6 md:p-8 border-t-4 border-t-primary">
          <StaffQueueBoard role={role} />
        </CareqCard>
      </section>
    </div>
  );
}
