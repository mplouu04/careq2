"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { CareqButton, FormError, FormHelperText } from "@/components/careq";
import type { StaffQueueRow } from "@/lib/visits/queue-board";

type Role = "admin" | "receptionist" | "nurse" | "doctor";

export function StaffQueueBoard({ role }: { role: Role }) {
  const [tickets, setTickets] = useState<StaffQueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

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

  async function progress(
    ticket: StaffQueueRow,
    nextStatus: StaffQueueRow["status"]
  ) {
    setBusy(true);
    setError(null);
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
    const buttons: Array<{ label: string; next: StaffQueueRow["status"] }> = [];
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
    if (
      role !== "admin" &&
      (ticket.status === "waiting" ||
        ticket.status === "called" ||
        ticket.status === "with_nurse" ||
        ticket.status === "with_doctor")
    ) {
      buttons.push({ label: "No-show", next: "no_show" });
    }
    return buttons;
  }

  if (loading) {
    return <p className="text-body-md text-on-surface-variant">Loading queue…</p>;
  }

  return (
    <div className="space-y-4">
      {error && <FormError message={error} />}
      {info && !error && <FormHelperText>{info}</FormHelperText>}

      {role !== "admin" && (
        <CareqButton
          type="button"
          disabled={busy}
          onClick={() => void callNext()}
          className="min-h-[44px]"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Call next
        </CareqButton>
      )}

      {tickets.length === 0 ? (
        <p className="text-body-md text-on-surface-variant">No active tickets today.</p>
      ) : (
        <ul className="space-y-3">
          {tickets.map((t) => (
            <li
              key={t.ticketId}
              className="rounded-xl border border-outline-variant p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-title-md font-semibold text-on-surface">
                  {t.ticketCode} · {t.patientName}
                </p>
                <p className="text-body-sm text-on-surface-variant">
                  {t.serviceName ?? "Visit"} · {t.status}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {actionsFor(t).map((a) => (
                  <CareqButton
                    key={a.label}
                    type="button"
                    variant="outline"
                    disabled={busy}
                    className="min-h-[44px]"
                    onClick={() => void progress(t, a.next)}
                  >
                    {a.label}
                  </CareqButton>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
