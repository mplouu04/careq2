"use client";

import { Users, CircleDot } from "lucide-react";
import { StatCard, StatsRowSkeleton } from "@/components/careq";
import { clinicHoursLabel, isClinicOpenNow } from "@/lib/clinic-hours";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PublicDisplayPayload } from "@/lib/visits/public-display";

/** Compact clinic presence strip — no wait-time estimates (CF-04E). */
export function ClinicStatusBar({ className }: { className?: string }) {
  const open = isClinicOpenNow();
  const { data, connection } = useBoundedPoll<PublicDisplayPayload & { fields?: string[] }>(
    "/api/queue/public",
    { intervalMs: 15_000, pauseWhenHidden: true }
  );

  if (!data && connection === "connecting") {
    return <StatsRowSkeleton className={className} />;
  }

  const waiting = data?.waiting?.length ?? 0;
  const called = data?.called?.length ?? 0;

  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-3 gap-3 ${className ?? ""}`}
      aria-live="polite"
    >
      <StatCard
        label="Waiting"
        value={String(waiting)}
        subtext={connection === "live" ? "Live board" : "Board updating…"}
        icon={Users}
      />
      <StatCard
        label="Called"
        value={String(called)}
        subtext="On the display now"
        icon={Users}
      />
      <StatCard
        label="Clinic"
        value={open ? "Open" : "Closed"}
        subtext={clinicHoursLabel()}
        icon={CircleDot}
      />
    </div>
  );
}
