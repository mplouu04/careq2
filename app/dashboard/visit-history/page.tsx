import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { CareqCard, ErrorState, PageHeader } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { createServiceClient } from "@/lib/supabase/service";

const PAGE_SIZE = 20;
const date = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

export default async function DoctorVisitHistory({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page: requestedPage } = await searchParams;
  const session = await getStaffSession();
  if (!session) redirect("/login");
  if (session.staff.role !== "doctor") redirect("/dashboard");
  const page = Number(requestedPage ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(Number.MAX_SAFE_INTEGER / PAGE_SIZE)) {
    redirect("/dashboard/visit-history");
  }
  const first = (page - 1) * PAGE_SIZE;
  const { data, count, error } = await createServiceClient().from("queue_tickets")
    .select("ticket_code, completed_at, visit_id, visits!inner(patients!inner(first_name, last_name), clinic_services(name))", { count: "exact" })
    .eq("status", "completed")
    .eq("visits.consulting_doctor_staff_id", session.staff.id)
    .order("completed_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .range(first, first + PAGE_SIZE - 1);
  const last = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  if (!error && page > last) redirect(`/dashboard/visit-history?page=${last}`);

  return (
    <>
      <PageHeader title="Visit history" subtitle="Consultations you completed." />
      {error ? <ErrorState title="Visit history unavailable" description="Reload the page to try again." /> : (
        <CareqCard className="p-4 md:p-5">
          {!data?.length ? <p className="text-body-md text-muted-foreground">You haven’t completed a consultation yet.</p> : (
            <div className="overflow-x-auto" role="region" aria-label="Completed consultations" tabIndex={0}>
              <table className="w-full text-left text-body-sm" role="table">
                <caption className="sr-only">Your completed consultations, newest first</caption>
                <thead className="sr-only text-muted-foreground lg:not-sr-only lg:table-header-group">
                  <tr>
                    {["Ticket", "Patient and service", "Completed", "Record"].map((label) => (
                      <th key={label} scope="col" className="px-2 py-2 font-semibold">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="block lg:table-row-group" role="rowgroup">
                  {data.map((row) => (
                    <tr key={row.visit_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-b border-border px-2 py-3 lg:table-row lg:border-b-0 lg:border-t" role="row">
                      <th scope="row" className="col-span-2 font-semibold tabular-nums lg:px-2 lg:py-3">{row.ticket_code}</th>
                      <td className="col-span-2 min-w-0 lg:px-2 lg:py-3" role="cell">
                        <p className="break-words">{row.visits.patients.first_name} {row.visits.patients.last_name}</p>
                        <p className="text-muted-foreground">{row.visits.clinic_services?.name ?? "Visit"}</p>
                      </td>
                      <td className="text-muted-foreground lg:px-2 lg:py-3" role="cell">{row.completed_at ? date.format(new Date(row.completed_at)) : "Unavailable"}</td>
                      <td className="lg:px-2 lg:py-3" role="cell"><Button asChild variant="outline" size="sm">
                        <Link href={`/dashboard/assessments/${row.visit_id}`} prefetch={false}>View<span className="sr-only"> visit {row.ticket_code}</span></Link>
                      </Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {last > 1 && (
            <nav aria-label="Visit history pages" className="mt-4 flex flex-wrap items-center gap-3">
              {page > 1 && <Button variant="outline" asChild><Link href={`?page=${page - 1}`}>Previous</Link></Button>}
              <p className="text-body-sm text-muted-foreground">Page {page} of {last}</p>
              {page < last && <Button variant="outline" asChild><Link href={`?page=${page + 1}`}>Next</Link></Button>}
            </nav>
          )}
        </CareqCard>
      )}
    </>
  );
}
