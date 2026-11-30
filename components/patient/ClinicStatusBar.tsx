"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { clinicHoursLabel, isClinicOpenNow } from "@/lib/clinic-hours";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PublicDisplayPayload } from "@/lib/visits/public-display";

/** Compact clinic presence strip. No wait-time estimates (CF-04E). */
export function ClinicStatusBar({ className }: { className?: string }) {
  const open = isClinicOpenNow();
  const { data, connection } = useBoundedPoll<PublicDisplayPayload & { fields?: string[] }>(
    "/api/queue/public",
    { intervalMs: 15_000, pauseWhenHidden: true }
  );

  if (!data && connection === "connecting") {
    return (
      <div role="status" aria-busy="true" aria-label="Loading clinic status" className={className}>
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    );
  }

  const waiting = data?.waiting?.length ?? 0;
  const called = data?.called?.length ?? 0;
  const items = [
    { label: open ? "Open now" : "Closed", value: clinicHoursLabel() },
    { label: "Waiting", value: String(waiting) },
    { label: "Called", value: String(called) },
  ];

  return (
    <dl className={cn("careq-card grid grid-cols-3 divide-x divide-border", className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-3 py-3 md:px-4">
          <dt className="text-body-sm text-muted-foreground">{item.label}</dt>
          <dd className="truncate text-title-md text-foreground tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
