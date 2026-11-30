import { getStaffSession } from "@/lib/auth";
import { CareqCard } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";
import { ReceptionArrival } from "@/components/staff/ReceptionArrival";
import { cn } from "@/lib/utils";

export default async function DashboardPage() {
  const session = await getStaffSession();
  const role = session!.staff.role;
  const desk = role === "admin" || role === "receptionist";

  return (
    <div className={cn("grid gap-6", desk && "lg:grid-cols-[minmax(20rem,26rem)_1fr] lg:items-start")}>
      {desk && (
        <section aria-labelledby="arrival-heading" className="space-y-3">
          <div>
            <h1 id="arrival-heading" className="text-headline-md text-foreground">
              Arrival
            </h1>
            <p className="text-body-sm text-muted-foreground mt-1">
              Confirm physical arrival after identity verification. Patient signals alone do not
              create visits or tickets.
            </p>
          </div>
          <CareqCard className="p-4 md:p-5">
            <ReceptionArrival />
          </CareqCard>
        </section>
      )}

      <section aria-labelledby="queue-heading" className="space-y-3 min-w-0">
        <div>
          {desk ? (
            <h2 id="queue-heading" className="text-headline-md text-foreground">
              Today’s queue
            </h2>
          ) : (
            <h1 id="queue-heading" className="text-headline-md text-foreground">
              Queue
            </h1>
          )}
          <p className="text-body-sm text-muted-foreground mt-1">
            {role === "admin"
              ? "View only. Clinical queue actions belong to reception, nurses and doctors."
              : "Call the next patient in order, then move each ticket through the visit."}
          </p>
        </div>
        <CareqCard className="p-4 md:p-5">
          <StaffQueueBoard role={role} />
        </CareqCard>
      </section>
    </div>
  );
}
