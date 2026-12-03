"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import {
  CareqButton,
  ConfirmDialog,
  FormError,
  FormField,
  FormHelperText,
  LoadingState,
  StatusBadge,
  type QueueStatusVariant,
} from "@/components/careq";
import { Button, buttonVariants } from "@/components/ui/button";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";

type AppointmentRow = {
  id: string;
  status: string;
  startsAt: string | null;
  serviceName: string | null;
  serviceCode: string | null;
};

type Slot = { id: string; startsAt: string; remaining: number };

const headers = {
  "Content-Type": "application/json",
  "x-careq-patient": "1",
};

const LABEL: Record<string, string> = {
  pending: "Upcoming",
  confirmed: "Upcoming",
  arrived: "Active visit",
  in_service: "Active visit",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "Missed",
};

const VARIANT: Record<string, QueueStatusVariant> = {
  pending: "pending",
  confirmed: "confirmed",
  arrived: "in_service",
  in_service: "in_service",
  completed: "completed",
  cancelled: "cancelled",
  no_show: "no_show",
};

function bucket(status: string): "upcoming" | "active" | "completed" | "cancelled" {
  if (status === "arrived" || status === "in_service") return "active";
  if (status === "completed") return "completed";
  if (status === "cancelled" || status === "no_show") return "cancelled";
  return "upcoming";
}

/**
 * Patient appointment list with cancel and reschedule against CF-04C session APIs.
 */
export function PatientVisitsView() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [newSlotId, setNewSlotId] = useState("");

  const appointmentFeed = useBoundedPoll<{ appointments: AppointmentRow[] }>("/api/appointments", {
    enabled: authed, intervalMs: 20_000, requestTimeoutMs: 5_000,
  });
  const appointments = appointmentFeed.data?.appointments ?? [];

  useEffect(() => {
    void (async () => {
      const session = await fetch("/api/patient/session", { headers }).catch(() => null);
      setAuthed(Boolean(session?.ok));
      setReady(true);
    })();
  }, []);

  async function openReschedule(a: AppointmentRow) {
    setError(null);
    setRescheduleId(a.id);
    setNewSlotId("");
    setSlots([]);
    if (!a.startsAt || !a.serviceCode) return;
    const date = a.startsAt.slice(0, 10);
    const res = await fetch(
      `/api/appointments/availability?date=${encodeURIComponent(date)}&serviceCode=${encodeURIComponent(a.serviceCode)}`
    );
    if (res.ok) {
      const body = (await res.json()) as { slots: Slot[] };
      setSlots((body.slots ?? []).filter((s) => s.remaining > 0));
    }
  }

  async function confirmCancel() {
    if (!cancelId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "cancel", appointmentId: cancelId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Unable to cancel.");
        return;
      }
      setCancelId(null);
      appointmentFeed.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function confirmReschedule() {
    if (!rescheduleId || !newSlotId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "reschedule",
          appointmentId: rescheduleId,
          newSlotId,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Unable to reschedule.");
        return;
      }
      setRescheduleId(null);
      appointmentFeed.refresh();
    } finally {
      setLoading(false);
    }
  }

  if (!ready) return <LoadingState label="Loading your visits…" className="py-2" />;

  if (!authed || appointmentFeed.error === "Unauthorized") {
    return (
      <div className="space-y-4">
        <p className="text-body-md text-foreground">
          Verify your email to see your appointments. Reception can also look them up for you.
        </p>
        <Link
          href={`/patient/verify?next=${encodeURIComponent("/patient/visits")}`}
          className={buttonVariants({ size: "lg", className: "w-full" })}
        >
          Verify email
        </Link>
      </div>
    );
  }
  if (!appointmentFeed.data) return appointmentFeed.error
    ? <FormError message="Unable to load visits. Reconnecting…" />
    : <LoadingState label="Loading your visits…" className="py-2" />;

  const groups = {
    upcoming: appointments.filter((a) => bucket(a.status) === "upcoming"),
    active: appointments.filter((a) => bucket(a.status) === "active"),
    completed: appointments.filter((a) => bucket(a.status) === "completed"),
    cancelled: appointments.filter((a) => bucket(a.status) === "cancelled"),
  };

  function Section({
    title,
    rows,
    actions,
  }: {
    title: string;
    rows: AppointmentRow[];
    actions?: boolean;
  }) {
    if (rows.length === 0) return null;
    return (
      <section className="space-y-3">
        <h2 className="text-title-md text-foreground">{title}</h2>
        <ul className="divide-y divide-border rounded-md border border-border">
          {rows.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 p-4">
              <div>
                <p className="flex flex-wrap items-center gap-2 text-body-md font-medium text-foreground">
                  {a.serviceName ?? "Visit"}
                  <StatusBadge
                    status={VARIANT[a.status] ?? "pending"}
                    label={LABEL[a.status] ?? a.status.replace(/_/g, " ")}
                  />
                </p>
                <p className="text-body-sm text-muted-foreground">
                  {a.startsAt
                    ? new Date(a.startsAt).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "Asia/Manila",
                      })
                    : "Time pending"}
                </p>
              </div>
              {actions && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={loading}
                    onClick={() => openReschedule(a)}
                  >
                    Reschedule
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={loading}
                    onClick={() => setCancelId(a.id)}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      {error && <FormError message={error} />}

      {appointments.length === 0 ? (
        <div className="space-y-3">
          <p className="text-body-md text-foreground">No visits yet.</p>
          <Link href="/patient/book" className={buttonVariants({ size: "lg", className: "w-full" })}>
            Book a visit
          </Link>
        </div>
      ) : (
        <>
          <Section title="Active visits" rows={groups.active} />
          <Section title="Upcoming" rows={groups.upcoming} actions />
          <Section title="Completed" rows={groups.completed} />
          <Section title="Cancelled or missed" rows={groups.cancelled} />
        </>
      )}

      <ConfirmDialog
        open={Boolean(cancelId)}
        onOpenChange={(open) => !open && setCancelId(null)}
        title="Cancel this appointment?"
        description="This frees the clinic time for someone else. You can book again later."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setCancelId(null)}>
              Keep appointment
            </Button>
            <CareqButton type="button" disabled={loading} onClick={confirmCancel}>
              {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Cancel appointment
            </CareqButton>
          </>
        }
      />

      <ConfirmDialog
        open={Boolean(rescheduleId)}
        onOpenChange={(open) => !open && setRescheduleId(null)}
        title="Pick a new time"
        description="Only open times on the same day are listed. Availability is checked again when you confirm."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setRescheduleId(null)}>
              Back
            </Button>
            <CareqButton type="button" disabled={loading || !newSlotId} onClick={confirmReschedule}>
              {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Confirm new time
            </CareqButton>
          </>
        }
      >
        {slots.length === 0 ? (
          <FormHelperText>No other open times on this day.</FormHelperText>
        ) : (
          <FormField id="newSlot" label="New time" required>
            {(field) => (
              <select
                {...field}
                className="flex h-12 min-h-12 w-full rounded-md border border-input bg-card px-4 text-body-md"
                value={newSlotId}
                onChange={(e) => setNewSlotId(e.target.value)}
              >
                <option value="">Choose a time</option>
                {slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {new Date(s.startsAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Asia/Manila",
                    })}
                  </option>
                ))}
              </select>
            )}
          </FormField>
        )}
      </ConfirmDialog>
    </div>
  );
}
