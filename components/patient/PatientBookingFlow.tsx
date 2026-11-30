"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import {
  CareqButton,
  FormLabel,
  FormSelect,
  FormError,
  FormHelperText,
  LoadingState,
  StatusBadge,
  type QueueStatusVariant,
} from "@/components/careq";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const APPT_VARIANT: Record<string, QueueStatusVariant> = {
  pending: "pending",
  confirmed: "confirmed",
  checked_in: "in_service",
  completed: "completed",
  cancelled: "cancelled",
  no_show: "no_show",
};

type Service = { id: string; code: string; name: string };
type Slot = {
  id: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  startsAt: string;
  endsAt: string;
  remaining: number;
};
type AppointmentRow = {
  id: string;
  status: string;
  startsAt: string | null;
  serviceName: string | null;
};

const headers = {
  "Content-Type": "application/json",
  "x-careq-patient": "1",
};

export function PatientBookingFlow() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [services, setServices] = useState<Service[]>([]);
  const [dates, setDates] = useState<string[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState("");
  const [slotId, setSlotId] = useState("");
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const session = await fetch("/api/patient/session", { headers });
      setAuthed(session.ok);
      setReady(true);
      if (!session.ok) return;

      const [svcRes, listRes] = await Promise.all([
        fetch("/api/appointments/availability?services=1"),
        fetch("/api/appointments", { headers }),
      ]);
      if (svcRes.ok) {
        const body = (await svcRes.json()) as { services: Service[] };
        setServices(body.services ?? []);
        if (body.services?.[0]) setServiceId(body.services[0].id);
      }
      if (listRes.ok) {
        const body = (await listRes.json()) as { appointments: AppointmentRow[] };
        setAppointments(body.appointments ?? []);
      }
    })();
  }, []);

  useEffect(() => {
    if (!serviceId) return;
    const code = services.find((s) => s.id === serviceId)?.code;
    void (async () => {
      const res = await fetch(
        `/api/appointments/availability?serviceCode=${encodeURIComponent(code ?? "")}`
      );
      if (!res.ok) return;
      const body = (await res.json()) as { dates: Array<{ date: string }> };
      setDates((body.dates ?? []).map((d) => d.date));
    })();
  }, [serviceId, services]);

  useEffect(() => {
    if (!date || !serviceId) return;
    const code = services.find((s) => s.id === serviceId)?.code;
    void (async () => {
      const res = await fetch(
        `/api/appointments/availability?date=${encodeURIComponent(date)}&serviceCode=${encodeURIComponent(code ?? "")}`
      );
      if (!res.ok) return;
      const body = (await res.json()) as { slots: Slot[] };
      setSlots(body.slots ?? []);
      setSlotId("");
    })();
  }, [date, serviceId, services]);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "book",
          slotId,
          serviceId,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        appointmentId?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to book.");
        return;
      }
      setInfo("Appointment booked.");
      const listRes = await fetch("/api/appointments", { headers });
      if (listRes.ok) {
        const list = (await listRes.json()) as { appointments: AppointmentRow[] };
        setAppointments(list.appointments ?? []);
      }
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }

  async function cancel(id: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "cancel", appointmentId: id }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Unable to cancel.");
        return;
      }
      setAppointments((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: "cancelled" } : a))
      );
    } finally {
      setLoading(false);
    }
  }

  if (!ready) {
    return <LoadingState label="Loading…" className="py-2" />;
  }

  if (!authed) {
    return (
      <div className="space-y-4">
        <p className="text-body-md text-on-surface">
          Verify your email first so we know which profile to book for.
        </p>
        <Button asChild size="lg" className="w-full">
          <a href="/patient/verify">Verify email</a>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {error && <FormError message={error} />}
      {info && !error && (
        <Alert variant="success">
          <CheckCircle2 aria-hidden />
          <AlertDescription>{info}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={book} className="space-y-4" method="post">
        <div>
          <FormLabel htmlFor="service">Service</FormLabel>
          <FormSelect
            id="service"
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            required
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </FormSelect>
        </div>
        <div>
          <FormLabel htmlFor="date">Date</FormLabel>
          <FormSelect
            id="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          >
            <option value="">Choose a date</option>
            {dates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </FormSelect>
          {dates.length === 0 && (
            <FormHelperText>No open dates right now. Try again later.</FormHelperText>
          )}
        </div>
        <div>
          <FormLabel htmlFor="slot">Time</FormLabel>
          <FormSelect
            id="slot"
            value={slotId}
            onChange={(e) => setSlotId(e.target.value)}
            required
            disabled={!date}
          >
            <option value="">Choose a time</option>
            {slots.map((s) => (
              <option key={s.id} value={s.id}>
                {new Date(s.startsAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                ({s.remaining} left)
              </option>
            ))}
          </FormSelect>
          <FormHelperText>
            Doctor choice is optional and not required for ordinary booking.
          </FormHelperText>
        </div>
        <CareqButton type="submit" disabled={loading || !slotId} className="w-full">
          {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Book appointment
        </CareqButton>
      </form>

      <section className="space-y-3">
        <h2 className="text-title-md text-foreground">Your appointments</h2>
        {appointments.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">No appointments yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {appointments.map((a) => (
              <li
                key={a.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-body-md font-medium text-foreground">
                    {a.serviceName ?? "Visit"}
                    <StatusBadge
                      status={APPT_VARIANT[a.status] ?? "pending"}
                      label={a.status.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}
                    />
                  </p>
                  <p className="text-body-sm text-muted-foreground">
                    {a.startsAt
                      ? new Date(a.startsAt).toLocaleString([], {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })
                      : "Time pending"}
                  </p>
                </div>
                {a.status !== "cancelled" && a.status !== "completed" && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={loading}
                      onClick={async () => {
                        setLoading(true);
                        setError(null);
                        try {
                          const res = await fetch("/api/visits/arrival", {
                            method: "POST",
                            headers,
                            body: JSON.stringify({
                              action: "signal",
                              appointmentId: a.id,
                            }),
                          });
                          if (!res.ok) {
                            const body = (await res.json().catch(() => null)) as {
                              error?: string;
                            } | null;
                            setError(body?.error ?? "Unable to signal arrival.");
                            return;
                          }
                          setInfo(
                            "Arrival signal sent. Reception still confirms you in person before a ticket is issued."
                          );
                        } finally {
                          setLoading(false);
                        }
                      }}
                    >
                      I&apos;m here
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={loading}
                      onClick={() => cancel(a.id)}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
