"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import {
  CareqButton,
  CareqCard,
  FormLabel,
  FormSelect,
  StatusBadge,
  type QueueStatusVariant,
} from "@/components/careq";
import { Button } from "@/components/ui/button";
import { StaffAssistedBooking } from "@/components/staff/StaffAssistedBooking";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  status: string;
  patientId: string;
  patientName: string;
  patientDob: string | null;
  startsAt: string | null;
  serviceName: string | null;
};

type View = "today" | "upcoming" | "history";

const VARIANT: Record<string, QueueStatusVariant> = {
  pending: "pending",
  confirmed: "confirmed",
  cancelled: "cancelled",
  completed: "completed",
  no_show: "no_show",
  arrived: "in_service",
  in_service: "in_service",
};

const STATUSES = ["pending", "confirmed", "arrived", "in_service", "completed", "cancelled", "no_show"];

function clinicYmd(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

function rangeFor(view: View, day: string): { from: string; to: string } {
  if (day) return { from: day, to: day };
  if (view === "today") return { from: clinicYmd(), to: clinicYmd() };
  if (view === "upcoming") return { from: clinicYmd(1), to: clinicYmd(60) };
  return { from: clinicYmd(-90), to: clinicYmd(-1) };
}

const VIEWS: Array<{ id: View; label: string }> = [
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "history", label: "History" },
];

/** Reception appointment list with a booking/manage panel. Booking never issues a ticket. */
export function ReceptionAppointments({
  initialPatient,
}: {
  initialPatient?: { id: string; label: string };
}) {
  const [view, setView] = useState<View>("today");
  const [day, setDay] = useState("");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<{ key: string; patient?: { id: string; label: string } } | null>(
    initialPatient ? { key: initialPatient.id, patient: initialPatient } : null
  );

  const load = useCallback(async () => {
    const { from, to } = rangeFor(view, day);
    const qs = new URLSearchParams({ from, to });
    if (status) qs.set("status", status);
    setLoading(true);
    try {
      const res = await fetch(`/api/appointments?${qs}`);
      if (!res.ok) {
        setError("Unable to load appointments.");
        return;
      }
      const body = (await res.json()) as { appointments: Row[] };
      setRows(body.appointments ?? []);
      setError(null);
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }, [view, day, status]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-headline-md text-foreground">Appointments</h1>
          <p className="mt-1 text-body-sm text-muted-foreground">
            Clinic-first booking. A queue number is issued only at confirmed arrival.
          </p>
        </div>
        <CareqButton type="button" onClick={() => setPanel({ key: crypto.randomUUID() })}>
          <Plus aria-hidden />
          New appointment
        </CareqButton>
      </div>

      {panel && (
        <CareqCard className="p-4 md:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-title-md text-foreground">
              {panel.patient ? "Manage appointment" : "New appointment"}
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close booking panel"
              onClick={() => setPanel(null)}
            >
              <X aria-hidden />
            </Button>
          </div>
          <div className="max-w-xl">
            <StaffAssistedBooking
              key={panel.key}
              initialPatient={panel.patient}
              onChanged={() => void load()}
            />
          </div>
        </CareqCard>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <div role="group" aria-label="Appointment view" className="flex rounded-md border border-border bg-card p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id && !day}
              onClick={() => {
                setView(v.id);
                setDay("");
              }}
              className={cn(
                "min-h-10 rounded px-4 text-body-sm font-medium transition-colors duration-micro",
                view === v.id && !day
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div>
          <FormLabel htmlFor="apptDay">Date</FormLabel>
          <input
            id="apptDay"
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="flex h-11 min-h-11 rounded-md border border-input bg-card px-3 text-body-sm"
          />
        </div>
        <div className="min-w-40">
          <FormLabel htmlFor="apptStatus">Status</FormLabel>
          <FormSelect id="apptStatus" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, " ")}
              </option>
            ))}
          </FormSelect>
        </div>
      </div>

      <CareqCard className="p-0">
        {error ? (
          <p role="alert" className="p-4 text-body-sm text-destructive">
            {error}
          </p>
        ) : loading && rows.length === 0 ? (
          <p className="flex items-center gap-2 p-4 text-body-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading appointments…
          </p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-body-sm text-muted-foreground">No appointments for this view.</p>
        ) : (
          <ul aria-label="Appointments" className="divide-y divide-border">
            {rows.map((r) => {
              const open = r.status === "pending" || r.status === "confirmed";
              return (
                <li
                  key={r.id}
                  className="grid gap-2 p-4 sm:grid-cols-[7rem_1fr_auto] sm:items-center sm:gap-4"
                >
                  <p className="text-body-sm tabular-nums text-muted-foreground">
                    {r.startsAt
                      ? new Date(r.startsAt).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "—"}
                  </p>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-body-md font-medium text-foreground">
                      {r.patientName}
                      <StatusBadge
                        status={VARIANT[r.status] ?? "pending"}
                        label={r.status.replace(/_/g, " ")}
                      />
                    </p>
                    <p className="text-body-sm text-muted-foreground">{r.serviceName ?? "Visit"}</p>
                  </div>
                  {open && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setPanel({
                          key: `${r.patientId}:${Date.now()}`,
                          patient: {
                            id: r.patientId,
                            label: `${r.patientName}${r.patientDob ? ` · ${r.patientDob}` : ""}`,
                          },
                        })
                      }
                    >
                      Cancel or reschedule
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CareqCard>
    </div>
  );
}
