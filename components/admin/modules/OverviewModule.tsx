"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, LoadingState, FormError } from "@/components/careq";

type Counts = {
  activeStaff: number;
  activeServices: number;
  activeRooms: number;
  activeTickets: number;
};

export function OverviewModule() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/admin/overview");
        const body = (await res.json()) as {
          counts?: Counts;
          timezone?: string | null;
          error?: string;
        };
        if (!res.ok) throw new Error(body.error ?? "Unable to load overview");
        if (!cancelled) {
          setCounts(body.counts ?? null);
          setTimezone(body.timezone ?? null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Unable to load overview");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Clinic configuration home. Patient registration, booking assistance and arrival confirmation stay on the reception desk."
      />
      {error && <FormError message={error} />}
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
