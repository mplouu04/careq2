"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Inbox, Loader2 } from "lucide-react";
import {
  ConfirmDialog,
  EmptyState,
  FormError,
  LoadingState,
  StatusBadge,
  type QueueStatusVariant,
} from "@/components/careq";
import { Button } from "@/components/ui/button";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { StaffQueueRow } from "@/lib/visits/queue-board";
import { cn } from "@/lib/utils";

type Role = "admin" | "receptionist" | "nurse" | "doctor";
type Status = StaffQueueRow["status"];

const STATUS: Partial<Record<Status, { label: string; variant: QueueStatusVariant }>> = {
  waiting: { label: "Waiting", variant: "waiting" },
  called: { label: "Called", variant: "called" },
  with_nurse: { label: "With nurse", variant: "in_service" },
  ready_for_doctor: { label: "Waiting for doctor", variant: "pending" },
  with_doctor: { label: "With doctor", variant: "in_service" },
  completed: { label: "Completed", variant: "completed" },
  no_show: { label: "No-show", variant: "no_show" },
};

const PAGE_SIZE = 20;
const FILTERS: Status[] = ["waiting", "called", "with_nurse", "ready_for_doctor", "with_doctor"];
const DOCTOR_FOCUS: Partial<Record<Status, number>> = { with_doctor: 0, ready_for_doctor: 1, called: 2 };

function actionsFor(ticket: StaffQueueRow, role: Role) {
  const buttons: Array<{ label: string; next: Status }> = [];
  if (ticket.status === "called" && role === "nurse") {
    buttons.push({ label: "Acknowledge / assess", next: "with_nurse" });
  }
  if ((ticket.status === "called" || ticket.status === "ready_for_doctor") && role === "doctor") {
    buttons.push({ label: "Start consult", next: "with_doctor" });
  }
  if (
    (ticket.status === "called" ||
      ticket.status === "with_nurse" ||
      ticket.status === "with_doctor") &&
    role === "doctor"
  ) {
    buttons.push({ label: "Complete visit", next: "completed" });
  }
  return buttons;
}

/** Assessment content is fetched on its own page; the database enforces care assignment. */
function assessmentLinkFor(ticket: StaffQueueRow, role: Role): string | null {
  if (role === "nurse" && ticket.status === "with_nurse") return "Open assessment";
  if (
    (role === "nurse" || role === "doctor") &&
    (ticket.status === "ready_for_doctor" || ticket.status === "with_doctor")
  ) {
    return "View assessment";
  }
  return null;
}

function AssessmentLink({
  ticket,
  role,
  size,
}: {
  ticket: StaffQueueRow;
  role: Role;
  size: "sm" | "lg";
}) {
  const label = assessmentLinkFor(ticket, role);
  if (!label) return null;
  return (
    <Button asChild size={size} variant={label === "Open assessment" ? "default" : "outline"}>
      <Link href={`/dashboard/assessments/${ticket.visitId}`}>{label}</Link>
    </Button>
  );
}

/**
 * Role-aware queue board. Doctors see a current-patient focus card first; nurses get theirs on the Nurse station.
 * `statuses` limits the board to those statuses. Polling uses useBoundedPoll (single-flight, visibility pause).
 */
export function StaffQueueBoard({ role, statuses }: { role: Role; statuses?: Status[] }) {
  const { data, connection, error: pollError, refresh } = useBoundedPoll<{
    tickets: StaffQueueRow[];
  }>("/api/queue/staff", { intervalMs: 12_000, pauseWhenHidden: true });

  const tickets = useMemo(
    () => (data?.tickets ?? []).filter((t) => !statuses || statuses.includes(t.status)),
    [data, statuses]
  );
  const filters = statuses ? FILTERS.filter((s) => statuses.includes(s)) : FILTERS;
  const loading = !data && connection === "connecting";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "">("");
  const [page, setPage] = useState(0);
  const [noShowTarget, setNoShowTarget] = useState<StaffQueueRow | null>(null);

  const focusTickets = useMemo(() => {
    if (role === "doctor") {
      return tickets
        .filter((t) => DOCTOR_FOCUS[t.status] !== undefined)
        .sort((a, b) => DOCTOR_FOCUS[a.status]! - DOCTOR_FOCUS[b.status]! || a.sequenceNo - b.sequenceNo);
    }
    return [];
  }, [tickets, role]);

  const current = focusTickets[0] ?? null;

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return tickets.filter(
      (t) =>
        (!statusFilter || t.status === statusFilter) &&
        (!q ||
          t.ticketCode.toLowerCase().includes(q) ||
          t.patientName.toLowerCase().includes(q) ||
          (t.serviceName ?? "").toLowerCase().includes(q))
    );
  }, [tickets, filter, statusFilter]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  async function callNext() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/queue/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "call_next" }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to call next.");
        return;
      }
      setInfo("Patient called.");
      refresh();
    } finally {
      setBusy(false);
    }
  }

  async function progress(ticket: StaffQueueRow, nextStatus: Status) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/queue/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "progress",
          ticketId: ticket.ticketId,
          expectedStatus: ticket.status,
          nextStatus,
        }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Transition failed.");
        return;
      }
      refresh();
    } finally {
      setBusy(false);
    }
  }

  // No-show only before care starts; never offered during an active assessment or consult.
  const canMarkNoShow = (t: StaffQueueRow) =>
    role !== "admin" && (t.status === "waiting" || t.status === "called");

  if (loading) {
    return <LoadingState label="Loading queue…" />;
  }

  const waitingCount = tickets.filter((t) => t.status === "waiting").length;
  const showError = error || pollError;

  return (
    <div className="space-y-4">
      {(connection === "stale" || connection === "offline") && (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-body-sm text-muted-foreground">
          {connection === "offline"
            ? "Updates paused. Reconnecting…"
            : "Connection is slow. Showing the last known queue."}
        </p>
      )}

      {current && (
        <section
          aria-labelledby="current-patient-heading"
          className="rounded-lg border-2 border-primary bg-card p-4 md:p-5"
        >
          <p id="current-patient-heading" className="text-label-md text-muted-foreground">
            Current consultation
          </p>
          <p className="mt-1 text-display-lg font-bold tabular-nums text-primary">
            {current.ticketCode}
          </p>
          <p className="text-headline-sm text-foreground">{current.patientName}</p>
          <p className="text-body-md text-muted-foreground">
            {current.serviceName ?? "Visit"}
            {" · "}
            {(STATUS[current.status] ?? { label: current.status }).label}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <AssessmentLink ticket={current} role={role} size="lg" />
            {actionsFor(current, role).map((a) => (
              <Button
                key={a.label}
                type="button"
                size="lg"
                disabled={busy}
                onClick={() => void progress(current, a.next)}
              >
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {a.label}
              </Button>
            ))}
            {canMarkNoShow(current) && (
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={busy}
                onClick={() => setNoShowTarget(current)}
              >
                No-show
              </Button>
            )}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm tabular-nums text-muted-foreground">
          {waitingCount} waiting, {tickets.length} in this queue
        </p>
        {(role === "nurse" || role === "doctor") && (
          <Button type="button" disabled={busy} onClick={() => void callNext()}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Call next
          </Button>
        )}
      </div>

      <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
        {[{ id: "" as const, label: "All", count: tickets.length }, ...filters.map((s) => ({
          id: s,
          label: STATUS[s]?.label ?? s,
          count: tickets.filter((t) => t.status === s).length,
        }))].map((f) => (
          <button
            key={f.id || "all"}
            type="button"
            aria-pressed={statusFilter === f.id}
            onClick={() => {
              setStatusFilter(f.id);
              setPage(0);
            }}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-body-sm transition-colors duration-micro",
              statusFilter === f.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted"
            )}
          >
            {f.label}
            <span className="tabular-nums opacity-80">{f.count}</span>
          </button>
        ))}
      </div>

      <label className="block">
        <span className="sr-only">Filter queue</span>
        <input
          type="search"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
          placeholder="Filter by ticket, name, or service"
          className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-body-sm"
        />
      </label>

      {showError && <FormError message={showError} />}
      <p role="status" className="sr-only">
        {info ?? ""}
      </p>

      {visible.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={tickets.length === 0 ? "No active tickets today" : "No matches"}
          description={
            tickets.length === 0
              ? "Tickets appear here once reception confirms a patient's arrival."
              : "Try a different filter."
          }
        />
      ) : (
        <div
          className="-mx-4 overflow-x-auto md:-mx-5"
          role="region"
          aria-label="Queue table"
          tabIndex={0}
        >
          <table className="w-full border-collapse text-left text-body-sm">
            <caption className="sr-only">Active tickets for today, in queue order</caption>
            <thead className="hidden md:table-header-group">
              <tr className="border-b border-border text-label-sm text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-semibold md:pl-5">
                  Ticket
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Patient
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Service
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold md:pr-5">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {pageRows.map((t) => {
                const status = STATUS[t.status] ?? {
                  label: t.status,
                  variant: "pending" as const,
                };
                return (
                  <tr
                    key={t.ticketId}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3 last:border-0 md:table-row md:p-0"
                  >
                    <td className="whitespace-nowrap font-semibold tabular-nums text-foreground md:px-3 md:py-2.5 md:pl-5">
                      {t.ticketCode}
                    </td>
                    <td className="min-w-0 text-foreground md:px-3 md:py-2.5">{t.patientName}</td>
                    <td className="col-span-3 row-start-2 text-muted-foreground md:col-auto md:row-auto md:px-3 md:py-2.5">
                      {t.serviceName ?? "Visit"}
                    </td>
                    <td className="col-start-3 row-start-1 md:px-3 md:py-2.5">
                      <StatusBadge status={status.variant} label={status.label} />
                    </td>
                    <td className="col-span-3 md:px-3 md:py-2 md:pr-5">
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        <AssessmentLink ticket={t} role={role} size="sm" />
                        {actionsFor(t, role).map((a) => (
                          <Button
                            key={a.label}
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void progress(t, a.next)}
                          >
                            {a.label}
                          </Button>
                        ))}
                        {canMarkNoShow(t) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            className="text-muted-foreground"
                            onClick={() => setNoShowTarget(t)}
                          >
                            No-show
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="Queue pages" className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </Button>
          <p className="text-body-sm tabular-nums text-muted-foreground">
            Page {currentPage + 1} of {pageCount}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={currentPage >= pageCount - 1}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </Button>
        </nav>
      )}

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
                if (t) void progress(t, "no_show");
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
