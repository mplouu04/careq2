"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import {
  CareqButton,
  FormChoice,
  FormError,
  FormField,
  FormHelperText,
  FormWarning,
  LoadingState,
} from "@/components/careq";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ClinicPublicInfo } from "@/lib/clinic-public";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";

type Service = { id: string; code: string; name: string };
type Slot = {
  id: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  startsAt: string;
  endsAt: string;
  remaining: number;
  previousDoctorAvailable?: boolean;
};

const headers = {
  "Content-Type": "application/json",
  "x-careq-patient": "1",
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" });
}

function formatDate(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

/**
 * Clinic-first booking: browse availability without a session; verify before reserve.
 * Draft service/date/slot survive verification via URL params (validated server-side on return).
 */
export function PatientBookingFlow({ clinic }: { clinic: Pick<ClinicPublicInfo, "name" | "address" | "phone" | "email"> }) {
  const search = useSearchParams();
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [serviceId, setServiceId] = useState(search.get("service") ?? "");
  const [date, setDate] = useState(search.get("date") ?? "");
  const [slotId, setSlotId] = useState(search.get("slot") ?? "");
  const [followUp, setFollowUp] = useState(false);
  const [previousDoctorId, setPreviousDoctorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availabilityNotice, setAvailabilityNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    serviceName: string;
    startsAt: string;
  } | null>(null);

  const catalog = useBoundedPoll<{ services: Service[] }>("/api/appointments/availability?services=1", {
    intervalMs: 40_000, maxBackoffMs: 120_000, requestTimeoutMs: 5_000,
  });
  const selectedService = catalog.data?.services.find((service) => service.id === serviceId);
  const serviceQuery = selectedService ? `serviceCode=${encodeURIComponent(selectedService.code)}` : "";
  const datesPoll = useBoundedPoll<{ dates: { date: string }[] }>(`/api/appointments/availability?${serviceQuery}`, {
    intervalMs: 30_000, maxBackoffMs: 120_000, requestTimeoutMs: 5_000, enabled: Boolean(serviceQuery),
  });
  const slotUrl = `/api/appointments/availability?date=${encodeURIComponent(date)}&${serviceQuery}${followUp ? "&previousDoctor=1" : ""}`;
  const slotsPoll = useBoundedPoll<{ slots: Slot[] }>(slotUrl, {
    intervalMs: 15_000, maxBackoffMs: 60_000, requestTimeoutMs: 5_000, enabled: Boolean(date && serviceQuery),
  });
  const services = catalog.data?.services ?? [];
  const dates = datesPoll.data?.dates.map((entry) => entry.date) ?? [];
  const slots = slotsPoll.data?.slots ?? [];
  const selectedSlot = slots.find((slot) => slot.id === slotId);
  const selectionAvailable = Boolean(selectedSlot && selectedSlot.remaining > 0 && selectedSlot.previousDoctorAvailable !== false);
  const availabilityError = catalog.error || datesPoll.error || slotsPoll.error;

  useEffect(() => {
    void (async () => {
      const session = await fetch("/api/patient/session", { headers, cache: "no-store" }).catch(() => null);
      if (!session) { setReady(true); return; }
      setAuthed(session.ok);
      setReady(true);
      if (session.ok) {
        const hist = await fetch("/api/visits/history", { headers }).catch(() => null);
        if (hist?.ok) {
          const body = (await hist.json()) as { previousConsultingDoctorId?: string | null };
          setPreviousDoctorId(body.previousConsultingDoctorId ?? null);
        }
      }
    })();
  }, []);

  useEffect(() => {
    const first = catalog.data?.services[0];
    if (first) setServiceId((current) => current || first.id);
  }, [catalog.data]);

  useEffect(() => {
    if (loading || !slotId || !catalog.data) return;
    if (!selectedService || (slotsPoll.data && !selectionAvailable)) {
      setAvailabilityNotice("That time is no longer available. Pick another.");
      setSlotId("");
    }
  }, [catalog.data, loading, selectedService, selectionAvailable, slotId, slotsPoll.data]);

  const verifyHref = useMemo(() => {
    const params = new URLSearchParams();
    if (serviceId) params.set("service", serviceId);
    if (date) params.set("date", date);
    if (slotId) params.set("slot", slotId);
    const draft = params.toString() ? `/patient/book?${params}` : "/patient/book";
    return `/patient/verify?next=${encodeURIComponent(draft)}`;
  }, [serviceId, date, slotId]);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    if (!authed) return;
    setLoading(true);
    setError(null);
    setConfirmation(null);
    try {
      // Revalidate the chosen slot is still open before reserving.
      if (selectedService && date) {
        const avail = await fetch(
          slotUrl, { cache: "no-store" }
        );
        if (!avail.ok) {
          setError("Could not check availability. Try again.");
          return;
        }
        const body = (await avail.json()) as { slots: Slot[] };
        const stillOpen = (body.slots ?? []).find((s) => s.id === slotId && s.remaining > 0 && s.previousDoctorAvailable !== false);
        if (!stillOpen) {
          setError("That time is no longer available. Pick another.");
          slotsPoll.refresh();
          datesPoll.refresh();
          setSlotId("");
          return;
        }
      }

      const res = await fetch("/api/appointments", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "book",
          slotId,
          serviceId,
          followUpFromDoctorStaffId: followUp && previousDoctorId ? previousDoctorId : null,
          preferredDoctorStaffId: followUp && previousDoctorId ? previousDoctorId : null,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to book.");
        if (res.status === 409) {
          slotsPoll.refresh();
          datesPoll.refresh();
        }
        return;
      }
      setConfirmation({
        serviceName: selectedService?.name ?? "Visit",
        startsAt: selectedSlot?.startsAt ?? "",
      });
      setSlotId("");
      slotsPoll.refresh();
      datesPoll.refresh();
    } catch {
      setError("Unable to connect. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!ready) {
    return <LoadingState label="Loading open times…" className="py-2" />;
  }

  if (confirmation) {
    return (
      <div className="space-y-4">
        <Alert variant="success">
          <CheckCircle2 aria-hidden />
          <AlertDescription>
            <span className="block font-medium text-foreground">Appointment booked</span>
            <span className="block">{clinic.name}</span>
            {clinic.address && <span className="block">{clinic.address}</span>}
            {clinic.phone && <a className="block underline" href={`tel:${clinic.phone.replace(/[^\d+]/g, "")}`}>{clinic.phone}</a>}
            {clinic.email && <a className="block break-all underline" href={`mailto:${clinic.email}`}>{clinic.email}</a>}
            <span className="block">
              {confirmation.serviceName}
              {confirmation.startsAt
                ? ` · ${new Date(confirmation.startsAt).toLocaleString([], {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Manila",
                  })}`
                : ""}
            </span>
          </AlertDescription>
        </Alert>
        <p className="text-body-md text-muted-foreground">
          Your queue number is issued after reception confirms you have arrived in person. Online
          booking does not put you in line.
        </p>
        <div className="grid gap-2">
          <a href="/patient/here" className={buttonVariants({ size: "lg", className: "w-full" })}>
            I&apos;m here when I arrive
          </a>
          <a
            href="/patient/visits"
            className={buttonVariants({ size: "lg", variant: "outline", className: "w-full" })}
          >
            View my visits
          </a>
          <Button type="button" variant="ghost" className="w-full" onClick={() => setConfirmation(null)}>
            Book another time
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <FormError message={error} />}
      {availabilityNotice && <FormWarning>{availabilityNotice}</FormWarning>}
      {availabilityError && <FormWarning>Availability could not be refreshed. Reconnecting…</FormWarning>}

      <form onSubmit={book} className="space-y-5" method="post">
        <FormField id="service" label="Service" required>
          {(field) => (
            <select
              {...field}
              className="flex h-12 min-h-12 w-full rounded-md border border-input bg-card px-4 text-body-md"
              value={selectedService?.id ?? ""}
              onChange={(e) => {
                setServiceId(e.target.value);
                setDate("");
                setSlotId("");
                setAvailabilityNotice(null);
              }}
            >
              {!selectedService && <option value="">Choose an available service</option>}
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </FormField>

        <fieldset>
          <legend className="mb-2 text-label-md text-foreground">Date</legend>
          {dates.length === 0 ? (
            <FormHelperText>No open dates right now. Try again later, or ask reception.</FormHelperText>
          ) : (
            <div className="flex flex-wrap gap-2">
              {dates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setDate(d);
                    setSlotId("");
                    setAvailabilityNotice(null);
                  }}
                  className={cn(
                    "min-h-11 rounded-md border px-3 text-body-sm transition-colors duration-micro",
                    date === d
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-muted"
                  )}
                  aria-pressed={date === d}
                >
                  {formatDate(d)}
                </button>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-label-md text-foreground">Time</legend>
          {!date ? (
            <FormHelperText>Choose a date to see times.</FormHelperText>
          ) : slots.length === 0 ? (
            <FormHelperText>No times left on this day. Pick another date.</FormHelperText>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {slots.map((s) => {
                const open = s.remaining > 0 && s.previousDoctorAvailable !== false;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!open}
                    onClick={() => { setSlotId(s.id); setAvailabilityNotice(null); }}
                    className={cn(
                      "min-h-12 rounded-md border px-2 text-body-sm tabular-nums transition-colors duration-micro",
                      !open && "cursor-not-allowed border-border bg-muted text-muted-foreground line-through",
                      open &&
                        slotId === s.id &&
                        "border-primary bg-primary text-primary-foreground",
                      open &&
                        slotId !== s.id &&
                        "border-border bg-card text-foreground hover:bg-muted"
                    )}
                    aria-pressed={slotId === s.id}
                  >
                    {formatTime(s.startsAt)}
                    <span className="mt-0.5 block text-label-sm opacity-80">
                      {open ? "Available" : s.previousDoctorAvailable === false ? "Previous doctor unavailable" : "Full"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <FormHelperText className="mt-2">
            You do not need to pick a doctor for ordinary booking.
          </FormHelperText>
        </fieldset>

        {authed && previousDoctorId && (
          <FormChoice
            id="followUp"
            type="checkbox"
            checked={followUp}
            onChange={(e) => setFollowUp(e.target.checked)}
            label="Prefer the same doctor as last time (optional)"
          />
        )}

        {authed ? (
          <CareqButton type="submit" disabled={loading || !selectionAvailable} className="w-full">
            {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Reserve this time
          </CareqButton>
        ) : (
          <div className="space-y-3">
            <p className="text-body-md text-foreground">
              Times above are not reserved yet. Verify your email to complete booking.
            </p>
            {selectionAvailable ? (
              <a href={verifyHref} className={buttonVariants({ size: "lg", className: "w-full" })}>
                Verify email to reserve
              </a>
            ) : (
              <Button type="button" size="lg" className="w-full" disabled>
                Verify email to reserve
              </Button>
            )}
            <p className="text-body-sm text-muted-foreground">
              No email? Reception can book for you at the front desk.
            </p>
          </div>
        )}
      </form>
    </div>
  );
}
