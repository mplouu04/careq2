"use client";

import { useCallback, useEffect, useState } from "react";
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
import type { StaffQueueRow } from "@/lib/visits/queue-board";

type Role = "admin" | "receptionist" | "nurse" | "doctor";
type Status = StaffQueueRow["status"];

const STATUS: Partial<Record<Status, { label: string; variant: QueueStatusVariant }>> = {
  waiting: { label: "Waiting", variant: "waiting" },
  called: { label: "Called", variant: "called" },
  with_nurse: { label: "With nurse", variant: "in_service" },
  with_doctor: { label: "With doctor", variant: "in_service" },
  completed: { label: "Completed", variant: "completed" },
  no_show: { label: "No-show", variant: "no_show" },
};

export function StaffQueueBoard({ role }: { role: Role }) {
  const [tickets, setTickets] = useState<StaffQueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [noShowTarget, setNoShowTarget] = useState<StaffQueueRow | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/queue/staff");
    if (!res.ok) {
      setError("Unable to load queue.");
      setLoading(false);
      return;
    }
    const body = (await res.json()) as { tickets: StaffQueueRow[] };
    setTickets(body.tickets ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(id);
  }, [refresh]);

  async function callNext() {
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
        ticketId?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to call next.");
        return;
      }
      setInfo("Patient called.");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function progress(ticket: StaffQueueRow, nextStatus: Status) {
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
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  function actionsFor(ticket: StaffQueueRow) {
    const buttons: Array<{ label: string; next: Status }> = [];
    if (ticket.status === "called" && role === "nurse") {
      buttons.push({ label: "Acknowledge / assess", next: "with_nurse" });
    }
    if (ticket.status === "called" && role === "doctor") {
      buttons.push({ label: "Start consult", next: "with_doctor" });
    }
    if (ticket.status === "with_nurse" && (role === "nurse" || role === "doctor")) {
      buttons.push({ label: "To doctor", next: "with_doctor" });
    }
    if (
      (ticket.status === "called" ||
        ticket.status === "with_nurse" ||
        ticket.status === "with_doctor") &&
      (role === "nurse" || role === "doctor")
    ) {
      buttons.push({ label: "Complete", next: "completed" });
    }
    return buttons;
  }

  const canMarkNoShow = (t: StaffQueueRow) =>
    role !== "admin" &&
    (t.status === "waiting" ||
      t.status === "called" ||
      t.status === "with_nurse" ||
      t.status === "with_doctor");

  if (loading) {
    return <LoadingState label="Loading queue…" />;
  }

  const waitingCount = tickets.filter((t) => t.status === "waiting").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-muted-foreground tabular-nums">
          {waitingCount} waiting · {tickets.length} active today
        </p>
        {role !== "admin" && (
          <Button type="button" disabled={busy} onClick={() => void callNext()}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Call next
          </Button>
        )}
      </div>

      {error && <FormError message={error} />}
      <p role="status" className="sr-only">
        {info ?? ""}
      </p>

      {tickets.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No active tickets today"
          description="Tickets appear here once reception confirms a patient's arrival."
        />
      ) : (
        // Below md each row stacks (ticket, patient, status / service / actions) so actions stay on screen.
        // Focusable scroll region: at 200% text the md+ table may exceed the viewport (WCAG 1.4.10 table exception).
        <div className="-mx-4 overflow-x-auto md:-mx-5" role="region" aria-label="Queue table" tabIndex={0}>
          <table className="w-full border-collapse text-left text-body-sm">
            <caption className="sr-only">Active tickets for today, in queue order</caption>
            <thead className="hidden md:table-header-group">
              <tr className="border-b border-border text-label-sm text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-semibold md:pl-5">Ticket</th>
                <th scope="col" className="px-3 py-2 font-semibold">Patient</th>
                <th scope="col" className="px-3 py-2 font-semibold">Service</th>
                <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                <th scope="col" className="px-3 py-2 font-semibold text-right md:pr-5">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {tickets.map((t) => {
                const status = STATUS[t.status] ?? { label: t.status, variant: "pending" as const };
                return (
                  <tr
                    key={t.ticketId}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3 last:border-0 md:table-row md:p-0"
                  >
                    <td className="whitespace-nowrap font-semibold text-foreground tabular-nums md:px-3 md:py-2.5 md:pl-5">
                      {t.ticketCode}
                    </td>
                    <td className="min-w-0 text-foreground md:px-3 md:py-2.5">{t.patientName}</td>
                    <td className="col-span-3 row-start-2 text-muted-foreground md:px-3 md:py-2.5">
                      {t.serviceName ?? "Visit"}
                    </td>
                    <td className="col-start-3 row-start-1 md:px-3 md:py-2.5">
                      <StatusBadge status={status.variant} label={status.label} />
                    </td>
                    <td className="col-span-3 md:px-3 md:py-2 md:pr-5">
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        {actionsFor(t).map((a) => (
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

      <ConfirmDialog
        open={noShowTarget !== null}
        onOpenChange={(open) => !open && setNoShowTarget(null)}
        title={`Mark ${noShowTarget?.ticketCode ?? ""} as no-show?`}
        description="The ticket leaves today's active queue."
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
