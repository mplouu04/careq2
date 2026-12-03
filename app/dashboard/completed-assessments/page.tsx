import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";
import { CareqCard, PageHeader, StatusBadge } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { listStaffQueueToday } from "@/lib/visits/queue-board";

const PAGE_SIZE = 20;
const STATUS = {
  ready_for_doctor: { label: "Waiting for doctor", variant: "pending" },
  with_doctor: { label: "With doctor", variant: "in_service" },
  completed: { label: "Completed", variant: "completed" },
} as const;

export default async function CompletedAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: requestedPage } = await searchParams;
  const session = await getStaffSession();
  if (!session) redirect("/login");
  if (session.staff.role !== "nurse") redirect(session.staff.role === "admin" ? "/admin" : "/dashboard");

  const rows = await listStaffQueueToday({ assessedBy: session.staff.id });
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number.parseInt(requestedPage ?? "1", 10) || 1), pageCount);
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <PageHeader
        title="Completed assessments"
        subtitle="Patients you assessed today. Open one to review it or record a correction."
      />
      <CareqCard className="p-4 md:p-5">
        {rows.length === 0 ? (
          <p className="text-body-md text-muted-foreground">
            No completed assessments yet today. They appear here once you complete one.
          </p>
        ) : (
          <div className="-mx-4 overflow-x-auto md:-mx-5" role="region" aria-label="Completed assessments" tabIndex={0}>
            <table className="w-full border-collapse text-left text-body-sm">
              <caption className="sr-only">Today&apos;s assessments you completed, in queue order</caption>
              <thead>
                <tr className="border-b border-border text-label-sm text-muted-foreground">
                  <th scope="col" className="px-3 py-2 pl-4 font-semibold md:pl-5">Ticket</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Patient</th>
                  <th scope="col" className="hidden px-3 py-2 font-semibold md:table-cell">Service</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2 pr-4 text-right font-semibold md:pr-5">
                    <span className="sr-only">Assessment</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => {
                  const status = STATUS[r.status as keyof typeof STATUS];
                  return (
                    <tr key={r.ticketId} className="border-b border-border last:border-0">
                      <td className="whitespace-nowrap px-3 py-2.5 pl-4 font-semibold tabular-nums md:pl-5">
                        {r.ticketCode}
                      </td>
                      <td className="px-3 py-2.5">{r.patientName}</td>
                      <td className="hidden px-3 py-2.5 text-muted-foreground md:table-cell">
                        {r.serviceName ?? "Visit"}
                      </td>
                      <td className="px-3 py-2.5">
                        {status && <StatusBadge status={status.variant} label={status.label} />}
                      </td>
                      <td className="px-3 py-2 pr-4 text-right md:pr-5">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/dashboard/assessments/${r.visitId}`}>
                            View<span className="sr-only"> assessment for {r.ticketCode}</span>
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pageCount > 1 && (
          <nav aria-label="Completed assessment pages" className="mt-4 flex items-center justify-between gap-3">
            {page > 1 ? (
              <Button asChild variant="outline">
                <Link href={`?page=${page - 1}`}>Previous</Link>
              </Button>
            ) : (
              <span />
            )}
            <p className="text-body-sm tabular-nums text-muted-foreground">
              Page {page} of {pageCount}
            </p>
            {page < pageCount ? (
              <Button asChild variant="outline">
                <Link href={`?page=${page + 1}`}>Next</Link>
              </Button>
            ) : (
              <span />
            )}
          </nav>
        )}
      </CareqCard>
    </>
  );
}
