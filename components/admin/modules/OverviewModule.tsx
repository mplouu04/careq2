"use client";

import Link from "next/link";
import { PageHeader, LoadingState, FormError } from "@/components/careq";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";

type Counts = {
  activeStaff: number;
  activeServices: number;
  activeRooms: number;
  activeTickets: number;
};

export function OverviewModule() {
  const { data, error } = useBoundedPoll<{ counts: Counts; timezone: string | null }>("/api/admin/overview", {
    intervalMs: 30_000, maxBackoffMs: 120_000, requestTimeoutMs: 5_000,
  });
  const { counts, timezone } = error ? {} : data ?? {};

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Clinic configuration home. Patient registration, booking assistance and arrival confirmation stay on the reception desk."
      />
      {error && <FormError message="Unable to refresh overview. Reconnecting…" />}
      {!counts && !error && <LoadingState label="Loading overview…" />}
      {counts && (
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["Active staff", counts.activeStaff, "/admin/staff"],
              ["Active services", counts.activeServices, "/admin/services"],
              ["Active rooms", counts.activeRooms, "/admin/rooms"],
              ["Active tickets today", counts.activeTickets, "/dashboard"],
            ] as const
          ).map(([label, value, href]) => (
            <div key={label} className="border-b border-border pb-3">
              <dt className="text-label-sm text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-headline-md tabular-nums text-foreground">{value}</dd>
              <dd>
                <Link href={href} className="mt-2 inline-flex text-body-sm text-primary underline-offset-4 hover:underline">
                  Open
                </Link>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {timezone && (
        <p className="mt-8 text-body-sm text-muted-foreground">
          Clinic timezone: <span className="text-foreground">{timezone}</span>
        </p>
      )}
    </div>
  );
}
