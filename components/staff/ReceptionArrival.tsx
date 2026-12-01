"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { FormError, FormLabel, FormSelect, LoadingState } from "@/components/careq";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  StaffPatientPicker,
  type StaffPatientHit,
} from "@/components/staff/StaffPatientPicker";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";

const staffSelect = "h-10 min-h-10 px-3 text-body-sm";

type Service = { id: string; code: string; name: string };
type AppointmentRow = {
  id: string;
  status: string;
  startsAt: string | null;
  serviceName: string | null;
};
type Signal = {
  id: string;
  patientId: string;
  patientName: string;
  appointmentId: string | null;
  signaledAt: string;
};

/**
 * Desk arrival: search/register patient, pick appointment or walk-in service,
 * confirm physical arrival via CF-04D RPC (creates visit + ticket).
 */
export function ReceptionArrival({
  initialPatient,
}: {
  initialPatient?: { id: string; label: string };
} = {}) {
  const [patientId, setPatientId] = useState(initialPatient?.id ?? "");
  const [patientLabel, setPatientLabel] = useState(initialPatient?.label ?? "");
  const [mode, setMode] = useState<"appointment" | "walkin">("walkin");
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [appointmentId, setAppointmentId] = useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    ticketCode: string;
    visitId: string;
  } | null>(null);

  const { data: signalData, refresh: refreshSignals } = useBoundedPoll<{
    signals: Signal[];
  }>("/api/visits/arrival", { intervalMs: 10_000, pauseWhenHidden: true });

  useEffect(() => {
    void (async () => {
      const svc = await fetch("/api/appointments/availability?services=1");
      if (svc.ok) {
        const s = (await svc.json()) as { services: Service[] };
        setServices(s.services ?? []);
        if (s.services?.[0]) setServiceId(s.services[0].id);
      }
    })();
  }, []);

  useEffect(() => {
    if (!patientId) {
      setAppointments([]);
      setAppointmentId("");
      return;
    }
    void (async () => {
      const res = await fetch(`/api/appointments?patientId=${encodeURIComponent(patientId)}`);
      if (!res.ok) return;
      const body = (await res.json()) as { appointments: AppointmentRow[] };
      const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
      const today = ymd(new Date());
      const open = (body.appointments ?? []).filter(
        (a) =>
          (a.status === "pending" || a.status === "confirmed") &&
          (!a.startsAt || ymd(new Date(a.startsAt)) === today)
      );
      setAppointments(open);
      setAppointmentId((prev) => (open.some((a) => a.id === prev) ? prev : open[0]?.id ?? ""));
      if (open.length > 0) setMode("appointment");
    })();
  }, [patientId]);

  function selectPatient(p: StaffPatientHit) {
    setPatientId(p.id);
    setPatientLabel(`${p.name} · ${p.dateOfBirth}`);
    setResult(null);
    setError(null);
  }

  function selectFromSignal(s: Signal) {
    setPatientId(s.patientId);
    setPatientLabel(`${s.patientName} (signaled)`);
    if (s.appointmentId) {
      setMode("appointment");
      setAppointmentId(s.appointmentId);
    } else {
      setMode("walkin");
    }
    setResult(null);
    setError(null);
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!patientId || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/visits/arrival", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          patientId,
          appointmentId: mode === "appointment" ? appointmentId || null : null,
          serviceId: mode === "walkin" ? serviceId : null,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        ticketCode?: string;
        visitId?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to confirm arrival.");
        return;
      }
      setResult({
        ticketCode: body?.ticketCode ?? "issued",
        visitId: body?.visitId ?? "",
      });
      refreshSignals();
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }

  const signals = signalData?.signals ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <aside aria-labelledby="signals-heading" className="order-2 space-y-2">
        <h2 id="signals-heading" className="text-title-md text-foreground">
          Signaled arrivals{signals.length > 0 ? ` (${signals.length})` : ""}
        </h2>
        <p className="text-body-sm text-muted-foreground">
          A signal never creates a visit or ticket. Confirm in person.
        </p>
        {!signalData ? (
          <LoadingState label="Loading signals…" className="py-1" />
        ) : signals.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">No pending signals.</p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border bg-card">
            {signals.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => selectFromSignal(s)}
                  aria-pressed={patientId === s.patientId}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body-sm font-medium text-foreground">
                      {s.patientName}
                    </span>
                    <span className="block text-label-sm text-muted-foreground">
                      {new Date(s.signaledAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {s.appointmentId ? " · booked" : " · walk-in"}
                    </span>
                  </span>
                  <span className="text-label-sm text-primary">Select</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <div className="order-1 min-w-0 space-y-5">
      <StaffPatientPicker
        selectedId={patientId}
        selectedLabel={patientLabel}
        onSelect={selectPatient}
        onClear={() => {
          setPatientId("");
          setPatientLabel("");
          setResult(null);
        }}
      />

      <form onSubmit={confirm} className="space-y-4" method="post">
        {error && <FormError message={error} />}
        {result && (
          <Alert variant="success">
            <CheckCircle2 aria-hidden />
            <AlertDescription>
              <span className="block font-medium">Physical arrival confirmed</span>
              <span className="block text-display-lg tabular-nums text-primary">
                {result.ticketCode}
              </span>
              <span className="block text-body-sm">Visit created and ticket issued.</span>
            </AlertDescription>
          </Alert>
        )}

        <div>
          <FormLabel htmlFor="arrivalMode">Arrival type</FormLabel>
          <FormSelect
            id="arrivalMode"
            className={staffSelect}
            value={mode}
            onChange={(e) => setMode(e.target.value as "appointment" | "walkin")}
          >
            <option value="walkin">Walk-in</option>
            <option value="appointment">Booked appointment</option>
          </FormSelect>
        </div>

        {mode === "appointment" ? (
          <div>
            <FormLabel htmlFor="appointmentPick">Today&apos;s appointment</FormLabel>
            {appointments.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                {patientId
                  ? "No open booking for today. Switch to walk-in, or book first."
                  : "Select a patient to load appointments."}
              </p>
            ) : (
              <FormSelect
                id="appointmentPick"
                className={staffSelect}
                value={appointmentId}
                onChange={(e) => setAppointmentId(e.target.value)}
                required
              >
                {appointments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.serviceName ?? "Visit"}
                    {a.startsAt
                      ? ` · ${new Date(a.startsAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}`
                      : ""}
                  </option>
                ))}
              </FormSelect>
            )}
          </div>
        ) : (
          <div>
            <FormLabel htmlFor="service">Service</FormLabel>
            {services.length === 0 ? (
              <LoadingState label="Loading services…" className="py-1" />
            ) : (
              <FormSelect
                id="service"
                className={staffSelect}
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
            )}
          </div>
        )}

        <Button
          type="submit"
          disabled={
            loading ||
            !patientId ||
            (mode === "appointment" ? !appointmentId : !serviceId)
          }
          className="w-full"
        >
          {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Confirm arrival and issue ticket
        </Button>
      </form>
      </div>
    </div>
  );
}
