import { requireReceptionPage } from "@/lib/reception/guard";
import { CareqCard } from "@/components/careq";
import { StaffQueueBoard } from "@/components/staff/StaffQueueBoard";

export default async function ReceptionQueuePage() {
  await requireReceptionPage();
  return (
    <section aria-labelledby="queue-heading" className="min-w-0 space-y-3">
      <div>
        <h1 id="queue-heading" className="text-headline-md text-foreground">
          Today&apos;s queue
        </h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Live view of active tickets. Calling and clinical steps belong to nurse and doctor.
        </p>
      </div>
      <CareqCard className="p-4 md:p-5">
        <StaffQueueBoard role="receptionist" />
      </CareqCard>
    </section>
  );
}
