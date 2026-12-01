"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import {
  CareqButton,
  ConfirmDialog,
  FormError,
  FormField,
  FormHelperText,
  FormLabel,
  FormSelect,
  StatusBadge,
  type QueueStatusVariant,
} from "@/components/careq";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  StaffPatientPicker,
  type StaffPatientHit,
} from "@/components/staff/StaffPatientPicker";
import { cn } from "@/lib/utils";

type Service = { id: string; code: string; name: string };
type Slot = { id: string; startsAt: string; remaining: number };
type AppointmentRow = {
  id: string;
  status: string;
  startsAt: string | null;
  serviceName: string | null;
  serviceCode: string | null;
};

const VARIANT: Record<string, QueueStatusVariant> = {
  pending: "pending",
  confirmed: "confirmed",
  cancelled: "cancelled",
  completed: "completed",
  no_show: "no_show",
  arrived: "in_service",
  in_service: "in_service",
};

function formatDate(ymd: string) {
  return new Date(`${ymd}T12:00:00`).toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** Reception booking: search/register patient, clinic-first slots, cancel/reschedule. */
export function StaffAssistedBooking({
  initialPatient,
  onChanged,
}: {
  initialPatient?: { id: string; label: string };
  onChanged?: () => void;
} = {}) {
  const [patientId, setPatientId] = useState(initialPatient?.id ?? "");
  const [patientLabel, setPatientLabel] = useState(initialPatient?.label ?? "");
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotId, setSlotId] = useState("");
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleDates, setRescheduleDates] = useState<string[]>([]);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleSlots, setRescheduleSlots] = useState<Slot[]>([]);
  const [newSlotId, setNewSlotId] = useState("");

  const selectedService = useMemo(
    () => services.find((s) => s.id === serviceId) ?? null,
    [services, serviceId]
  );

  useEffect(() => {
    void fetch("/api/appointments/availability?services=1")
      .then((r) => r.json())
      .then((body: { services: Service[] }) => {
        setServices(body.services ?? []);
        if (body.services?.[0]) setServiceId(body.services[0].id);
      });
  }, []);

  useEffect(() => {
    if (!serviceId || !selectedService) return;
    void fetch(
      `/api/appointments/availability?serviceCode=${encodeURIComponent(selectedService.code)}`
    )
      .then((r) => r.json())
      .then((body: { dates: Array<{ date: string }> }) => {
        setDates((body.dates ?? []).map((d) => d.date));
      });
  }, [serviceId, selectedService]);

  useEffect(() => {
    if (!date || !selectedService) return;
    void fetch(
      `/api/appointments/availability?date=${encodeURIComponent(date)}&serviceCode=${encodeURIComponent(selectedService.code)}`
    )
      .then((r) => r.json())
      .then((body: { slots: Slot[] }) => {
        setSlots(body.slots ?? []);
        setSlotId("");
      });
  }, [date, selectedService]);

  async function refreshAppointments(id: string) {
    const res = await fetch(`/api/appointments?patientId=${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const body = (await res.json()) as { appointments: AppointmentRow[] };
    setAppointments(body.appointments ?? []);
  }

  useEffect(() => {
    if (initialPatient?.id) void refreshAppointments(initialPatient.id);
  }, [initialPatient?.id]);

  function selectPatient(p: StaffPatientHit) {
    setPatientId(p.id);
    setPatientLabel(`${p.name} · ${p.dateOfBirth}`);
    void refreshAppointments(p.id);
  }

  async function book(e: React.FormEvent) {
    e.preventDefault();
    if (!patientId || !slotId || loading) return;
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "book",
          patientId,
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
      setInfo("Appointment booked. Queue number is issued only after physical arrival.");
      setSlotId("");
      await refreshAppointments(patientId);
      onChanged?.();
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }

  async function confirmCancel() {
    if (!cancelId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", appointmentId: cancelId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Unable to cancel.");
        return;
      }
      setCancelId(null);
      if (patientId) await refreshAppointments(patientId);
      onChanged?.();
    } finally {
      setLoading(false);
    }
  }

  async function openReschedule(a: AppointmentRow) {
    setRescheduleId(a.id);
    setNewSlotId("");
    setRescheduleDate("");
    setRescheduleSlots([]);
    const code = a.serviceCode;
    if (!code) return;
    const res = await fetch(
      `/api/appointments/availability?serviceCode=${encodeURIComponent(code)}`
    );
    if (res.ok) {
      const body = (await res.json()) as { dates: Array<{ date: string }> };
      setRescheduleDates((body.dates ?? []).map((d) => d.date));
    }
  }

  useEffect(() => {
    if (!rescheduleId || !rescheduleDate) return;
    const appt = appointments.find((a) => a.id === rescheduleId);
    if (!appt?.serviceCode) return;
    void fetch(
      `/api/appointments/availability?date=${encodeURIComponent(rescheduleDate)}&serviceCode=${encodeURIComponent(appt.serviceCode)}`
    )
      .then((r) => r.json())
      .then((body: { slots: Slot[] }) => {
        setRescheduleSlots((body.slots ?? []).filter((s) => s.remaining > 0));
        setNewSlotId("");
      });
  }, [rescheduleId, rescheduleDate, appointments]);

  async function confirmReschedule() {
    if (!rescheduleId || !newSlotId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      if (patientId) await refreshAppointments(patientId);
      onChanged?.();
      setInfo("Appointment rescheduled.");
    } finally {
      setLoading(false);
    }
  }

  const upcoming = appointments.filter(
    (a) => a.status === "pending" || a.status === "confirmed"
  );

  return (
    <div className="space-y-8">
      <StaffPatientPicker
        selectedId={patientId}
        selectedLabel={patientLabel}
        onSelect={selectPatient}
        onClear={() => {
          setPatientId("");
          setPatientLabel("");
          setAppointments([]);
        }}
      />

      <form onSubmit={book} className="space-y-4" method="post">
        {error && <FormError message={error} />}
        {info && !error && (
          <Alert variant="success">
            <CheckCircle2 aria-hidden />
            <AlertDescription>{info}</AlertDescription>
          </Alert>
        )}

        <div>
          <FormLabel htmlFor="staffService" required>
            Service
          </FormLabel>
          <FormSelect
            id="staffService"
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setDate("");
              setSlotId("");
            }}
            required
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </FormSelect>
        </div>

        <fieldset>
          <legend className="mb-2 text-label-md text-foreground">Date</legend>
          <div className="flex flex-wrap gap-2">
            {dates.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDate(d)}
                className={cn(
                  "min-h-11 rounded-md border px-3 text-body-sm",
                  date === d
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card hover:bg-muted"
                )}
                aria-pressed={date === d}
              >
                {formatDate(d)}
              </button>
            ))}
          </div>
          {dates.length === 0 && (
            <FormHelperText>No open dates for this service.</FormHelperText>
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-label-md text-foreground">Time</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {slots.map((s) => {
              const open = s.remaining > 0;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={!open}
                  onClick={() => setSlotId(s.id)}
                  className={cn(
                    "min-h-12 rounded-md border px-2 text-body-sm tabular-nums",
                    !open && "cursor-not-allowed bg-muted text-muted-foreground line-through",
                    open &&
                      slotId === s.id &&
                      "border-primary bg-primary text-primary-foreground",
                    open && slotId !== s.id && "border-border bg-card hover:bg-muted"
                  )}
                  aria-pressed={slotId === s.id}
                >
                  {new Date(s.startsAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Asia/Manila",
                  })}
                </button>
              );
            })}
          </div>
          <FormHelperText className="mt-2">
            Clinic-first booking. Doctor selection is not required.
          </FormHelperText>
        </fieldset>

        <CareqButton type="submit" disabled={loading || !patientId || !slotId} className="w-full">
          {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Book appointment
        </CareqButton>
      </form>

      {patientId && (
        <section className="space-y-3">
          <h2 className="text-title-md text-foreground">Upcoming for this patient</h2>
          {upcoming.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">No upcoming appointments.</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {upcoming.map((a) => (
                <li key={a.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 text-body-md font-medium">
                      {a.serviceName ?? "Visit"}
                      <StatusBadge
                        status={VARIANT[a.status] ?? "pending"}
                        label={a.status.replace(/_/g, " ")}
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
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => openReschedule(a)}
                    >
                      Reschedule
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => setCancelId(a.id)}
                    >
                      Cancel
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(cancelId)}
        onOpenChange={(o) => !o && setCancelId(null)}
        title="Cancel this appointment?"
        description="This frees the clinic time. Clinic policy for late cancels is not automated here."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setCancelId(null)}>
              Keep
            </Button>
            <CareqButton type="button" disabled={loading} onClick={confirmCancel}>
              Cancel appointment
            </CareqButton>
          </>
        }
      />

      <ConfirmDialog
        open={Boolean(rescheduleId)}
        onOpenChange={(o) => !o && setRescheduleId(null)}
        title="Reschedule appointment"
        description="Pick any open eligible date and time. Availability is checked again on confirm."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setRescheduleId(null)}>
              Back
            </Button>
            <CareqButton type="button" disabled={loading || !newSlotId} onClick={confirmReschedule}>
              Confirm new time
            </CareqButton>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="rsDate" label="Date" required>
            {(field) => (
              <select
                {...field}
                className="flex h-12 min-h-12 w-full rounded-md border border-input bg-card px-4"
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
              >
                <option value="">Choose a date</option>
                {rescheduleDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDate(d)}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField id="rsSlot" label="Time" required>
            {(field) => (
              <select
                {...field}
                className="flex h-12 min-h-12 w-full rounded-md border border-input bg-card px-4"
                value={newSlotId}
                onChange={(e) => setNewSlotId(e.target.value)}
                disabled={!rescheduleDate}
              >
                <option value="">Choose a time</option>
                {rescheduleSlots.map((s) => (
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
        </div>
      </ConfirmDialog>
    </div>
  );
}
