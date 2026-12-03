import { requireReceptionPage, patientFromSearch } from "@/lib/reception/guard";
import { ReceptionArrival } from "@/components/staff/ReceptionArrival";

export default async function ArrivalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireReceptionPage();
  return (
    <div className="space-y-6">
      <div>
        <h1 id="arrival-heading" className="text-headline-md text-foreground">
          Arrivals
        </h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Confirm physical presence to create the visit and issue a queue number.
        </p>
      </div>
      <ReceptionArrival initialPatient={patientFromSearch(await searchParams)} />
    </div>
  );
}
