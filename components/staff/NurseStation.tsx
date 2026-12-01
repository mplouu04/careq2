"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ConfirmDialog, FormError, LoadingState, StatusBadge } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { StaffQueueRow } from "@/lib/visits/queue-board";

const NEXT_COUNT = 5;

function sinceCalled(calledAt: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(calledAt).getTime()) / 60_000));
  return mins < 1 ? "called just now" : `called ${mins} min ago`;
}

/**
 * The nurse's working view: one current patient, the next few, and counts. Never the full board,
 * so it stays compact with hundreds of tickets; the full list lives on the Assessment queue.
 */
export function NurseStation({ staffId, assessedToday }: { staffId: string; assessedToday: number }) {
  const router = useRouter();
  const { data, connection, error: pollError, refresh } = useBoundedPoll<{
    tickets: StaffQueueRow[];
  }>("/api/queue/staff", { intervalMs: 12_000, pauseWhenHidden: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noShowTarget, setNoShowTarget] = useState<StaffQueueRow | null>(null);

  const tickets = useMemo(() => data?.tickets ?? [], [data]);

  const current = useMemo(
    () =>
      tickets.find((t) => t.status === "with_nurse" && t.assessingNurseId === staffId) ??
      tickets
        .filter((t) => t.status === "called")
        .sort(
          (a, b) => (a.calledAt ?? "").localeCompare(b.calledAt ?? "") || a.sequenceNo - b.sequenceNo
        )[0] ??
      null,
    [tickets, staffId]
  );

  const next = useMemo(
    () =>
      tickets
        .filter((t) => (t.status === "waiting" || t.status === "called") && t.ticketId !== current?.ticketId)
        .slice(0, NEXT_COUNT),
    [tickets, current]
  );

  const count = (s: StaffQueueRow["status"]) => tickets.filter((t) => t.status === s).length;

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/queue/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error ?? "Action failed.");
        return false;
      }
      return true;
    } catch {
      setError("Unable to connect. Refresh the queue before trying again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function transition(ticket: StaffQueueRow, nextStatus: StaffQueueRow["status"]) {
    return post({ action: "progress", ticketId: ticket.ticketId, expectedStatus: ticket.status, nextStatus });
  }

  async function startAssessment(ticket: StaffQueueRow) {
    if (busy) return;
    if (await transition(ticket, "with_nurse")) router.push(`/dashboard/assessments/${ticket.visitId}`);
    else refresh();
  }

  async function callNext() {
    if (busy) return;
    await post({ action: "call_next" });
    refresh();
  }

  if (!data && connection === "connecting") return <LoadingState label="Loading nurse station…" />;

  const mine = current?.status === "with_nurse";
  const showError = error || pollError;

  return (
    <div className="space-y-6">
      {(connection === "stale" || connection === "offline") && (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-body-sm text-muted-foreground">
          {connection === "offline"
            ? "Updates paused. Reconnecting…"
            : "Connection is slow. Showing the last known queue."}
        </p>
      )}

      <dl aria-label="Today's counts" className="flex flex-wrap gap-x-6 gap-y-1 text-body-sm">
        {[
          ["Waiting", count("waiting")],
          ["Called", count("called")],
          ["With nurse", count("with_nurse")],
          ["Waiting for doctor", count("ready_for_doctor")],
          ["Assessed by you today", assessedToday],
        ].map(([label, n]) => (
          <div key={label} className="flex gap-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums text-foreground">{n}</dd>
          </div>
        ))}
      </dl>

      {showError && <FormError message={showError} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section
          aria-labelledby="current-patient-heading"
          className="rounded-lg border border-border bg-card p-5"
        >
          <h2 id="current-patient-heading" className="text-title-md text-foreground">
            {mine ? "With you now" : current ? "Next to assess" : "No patient with you"}
          </h2>
          {current ? (
            <>
              <p className="mt-3 text-headline-lg font-bold tabular-nums text-primary">{current.ticketCode}</p>
              <p className="text-headline-sm text-foreground">{current.patientName}</p>
              <p className="mt-1 text-body-md text-muted-foreground">
                {current.serviceName ?? "Visit"}
                {current.calledAt && `, ${sinceCalled(current.calledAt)}`}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {mine ? (
                  <Button asChild size="lg">
                    <Link href={`/dashboard/assessments/${current.visitId}`}>Open assessment</Link>
                  </Button>
                ) : (
                  <>
                    <Button type="button" size="lg" disabled={busy} onClick={() => void startAssessment(current)}>
                      {busy && <Loader2 className="motion-safe:animate-spin" aria-hidden />}
                      Start assessment
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      className="text-muted-foreground"
                      onClick={() => setNoShowTarget(current)}
                    >
                      No-show
                    </Button>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-body-md text-muted-foreground">
                {count("waiting") > 0
                  ? "Call the next waiting patient to start an assessment."
                  : "Nobody is waiting. New arrivals appear here once reception confirms them."}
              </p>
              <Button
                type="button"
                size="lg"
                className="mt-5"
                disabled={busy || count("waiting") === 0}
                onClick={() => void callNext()}
              >
                {busy && <Loader2 className="motion-safe:animate-spin" aria-hidden />}
                Call next
              </Button>
            </>
          )}
        </section>

        <section aria-labelledby="next-patients-heading" className="min-w-0">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="next-patients-heading" className="text-title-md text-foreground">
              Next patients
            </h2>
            <Link
              href="/dashboard/assessment-queue"
              className="text-body-sm text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              View all
            </Link>
          </div>
          {next.length === 0 ? (
            <p className="mt-3 text-body-sm text-muted-foreground">No one else is waiting.</p>
          ) : (
            <ol className="mt-2 divide-y divide-border">
              {next.map((t) => (
                <li key={t.ticketId} className="flex items-center gap-3 py-2.5">
                  <span className="w-14 shrink-0 font-semibold tabular-nums text-foreground">{t.ticketCode}</span>
                  <span className="min-w-0 flex-1 truncate text-body-sm text-foreground">{t.patientName}</span>
                  <StatusBadge
                    status={t.status === "called" ? "called" : "waiting"}
                    label={t.status === "called" ? "Called" : "Waiting"}
                  />
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={noShowTarget !== null}
        onOpenChange={(open) => !open && setNoShowTarget(null)}
        title={`Mark ${noShowTarget?.ticketCode ?? ""} as no-show?`}
        description="The ticket leaves today's active queue. Manual confirmation only — no automatic timers."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setNoShowTarget(null)}>
              Keep in queue
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => {
                const t = noShowTarget;
                setNoShowTarget(null);
                if (t) void transition(t, "no_show").then(refresh);
              }}
            >
              Mark no-show
            </Button>
          </>
        }
      />
    </div>
  );
}
