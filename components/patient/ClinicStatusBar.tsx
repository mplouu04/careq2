import { getClinicOperatingHours, summarizeClinicHours } from "@/lib/clinic-hours";

export async function ClinicStatusBar() {
  const { status, groups } = summarizeClinicHours(await getClinicOperatingHours().catch(() => []));

  return (
    <section aria-labelledby="clinic-hours-heading" className="careq-card space-y-3 p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="clinic-hours-heading" className="text-title-md text-foreground">Clinic hours</h2>
        <p className={status === "Open now" ? "text-body-sm font-semibold text-success" : "text-body-sm text-muted-foreground"}>
          {status}
        </p>
      </div>
      {groups.length ? (
        <dl className="divide-y divide-border text-body-md">
          {groups.map(({ days, hours }) => (
            <div key={hours} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <dt className="font-medium text-foreground">{days}</dt>
              <dd className="text-muted-foreground">{hours}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-body-sm text-muted-foreground">Contact reception for clinic hours.</p>}
      <p className="text-body-sm text-muted-foreground">Philippine time (Asia/Manila)</p>
    </section>
  );
}
