"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError, LoadingState, StatusBadge } from "@/components/careq";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { StaffQueueRow } from "@/lib/visits/queue-board";

export function DoctorStation() {
  const { data, error, connection, refresh } = useBoundedPoll<{ tickets: StaffQueueRow[] }>(
    "/api/queue/staff", { intervalMs: 12_000, pauseWhenHidden: true }
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const tickets = data?.tickets ?? [];
  const active = tickets.filter((ticket) => ticket.status === "with_doctor");
  const ready = tickets.filter((ticket) => ticket.status === "ready_for_doctor");
  const called = tickets.filter((ticket) => ticket.status === "called");
  const waiting = tickets.filter((ticket) => ticket.status === "waiting");
  const current = active[0] ?? ready[0] ?? called[0];
  const next = [...ready, ...called, ...waiting].filter((ticket) => ticket !== current).slice(0, 5);

  async function callNext() {
    setBusy(true);
    setActionError(undefined);
    try {
      const response = await fetch("/api/queue/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "call_next" }),
      });
      if (!response.ok) throw new Error(response.status === 404 ? "No eligible patient is waiting." : "Unable to call the next patient.");
      refresh();
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : "Unable to call the next patient.");
    } finally {
      setBusy(false);
    }
  }

  if (!data && connection === "connecting") return <LoadingState label="Loading consultation queue…" />;
  return (
    <div className="space-y-6">
      <dl className="flex flex-wrap gap-x-5 gap-y-2 text-body-sm text-muted-foreground">
        {[[ "Waiting to call", waiting.length ], [ "Called", called.length ], [ "Ready", ready.length ], [ "In consultation", active.length ]].map(([label, count]) => (
          <div key={label} className="flex gap-2"><dt>{label}</dt><dd className="font-semibold tabular-nums text-foreground">{count}</dd></div>
        ))}
      </dl>
      {(actionError || error) && <FormError message={actionError || error || ""} />}
      {connection === "stale" && <p role="status" className="text-body-sm text-muted-foreground">Showing the last available queue.</p>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="doctor-current" className="rounded-lg border border-border bg-card p-5">
          <h2 id="doctor-current" className="text-title-md">
            {active.length ? "Current consultation" : current ? "Next consultation" : "No consultation in progress"}
          </h2>
          {current ? (
            <>
              <p className="mt-3 text-headline-lg font-bold tabular-nums text-primary">{current.ticketCode}</p>
              <p className="break-words text-headline-sm">{current.patientName}</p>
              <p className="mt-1 text-body-sm text-muted-foreground">{current.serviceName ?? "Visit"}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StatusBadge status={active.length ? "in_service" : ready.length ? "pending" : "called"} label={active.length ? "In consultation" : ready.length ? "Ready for consultation" : "Called"} />
                <span className="text-body-sm text-muted-foreground">{current.assessmentAvailable ? "Nursing assessment available" : "No completed nursing assessment"}</span>
              </div>
              <Button asChild size="lg" className="mt-5">
                <Link href={`/dashboard/assessments/${current.visitId}`} prefetch={false}>{active.length ? "Continue consultation" : "Open consultation"}</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="mt-2 text-body-sm text-muted-foreground">{waiting.length ? "Call the next eligible patient." : "Eligible patients will appear here when they are ready."}</p>
              <Button type="button" size="lg" className="mt-5" disabled={busy || !waiting.length} onClick={() => void callNext()}>
                {busy ? "Calling…" : "Call next"}
              </Button>
            </>
          )}
        </section>
        <section aria-labelledby="doctor-next" className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="doctor-next" className="text-title-md">Next patients</h2>
            <Link href="/dashboard/consultation-queue" className="text-body-sm text-primary underline-offset-4 hover:underline">View queue</Link>
          </div>
          {next.length ? (
            <ol className="mt-2 divide-y divide-border">
              {next.map((ticket) => (
                <li key={ticket.ticketId} className="flex items-baseline gap-3 py-3 text-body-sm">
                  <span className="w-14 shrink-0 font-semibold tabular-nums">{ticket.ticketCode}</span>
                  <span className="min-w-0 flex-1 truncate">{ticket.patientName}</span>
                  <span className="min-w-0 break-words text-right text-muted-foreground">{ticket.status === "ready_for_doctor" ? "Ready" : ticket.status === "called" ? "Called" : "Waiting"}</span>
                </li>
              ))}
            </ol>
          ) : <p className="mt-3 text-body-sm text-muted-foreground">No other eligible patients are waiting.</p>}
        </section>
      </div>
    </div>
  );
}
