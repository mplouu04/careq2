"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import {
  CareqButton,
  FormError,
  LoadingState,
  StatusBadge,
  type QueueStatusVariant,
} from "@/components/careq";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";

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

const APPT_VARIANT: Record<string, QueueStatusVariant> = {
  pending: "pending",
  confirmed: "confirmed",
  checked_in: "in_service",
  completed: "completed",
  cancelled: "cancelled",
  no_show: "no_show",
};

const SIGNALABLE = new Set(["pending", "confirmed"]);

/**
 * CF-04D arrival signal only. Never creates a visit or ticket; reception must confirm.
 */
export function PatientArriveFlow() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signaledId, setSignaledId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const session = await fetch("/api/patient/session", { headers });
      setAuthed(session.ok);
      if (session.ok) {
        const listRes = await fetch("/api/appointments", { headers });
        if (listRes.ok) {
          const body = (await listRes.json()) as { appointments: AppointmentRow[] };
          const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
          setAppointments(
            (body.appointments ?? []).filter(
              (a) =>
                SIGNALABLE.has(a.status) &&
                (!a.startsAt || a.startsAt.slice(0, 10) === today)
            )
          );
        }
      }
      setReady(true);
    })();
  }, []);

  async function signal(appointmentId: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/visits/arrival", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "signal", appointmentId }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to signal arrival.");
        return;
      }
      setSignaledId(appointmentId);
    } catch {
      setError("Unable to connect. Try again, or speak to reception.");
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
        <p className="text-body-md text-foreground">
          Verify your email so we can match your booking. This only tells reception you are here.
          Staff still confirm arrival before a ticket is issued.
        </p>
        <Link
          href={`/patient/verify?next=${encodeURIComponent("/patient/here")}`}
          className={buttonVariants({ size: "lg", className: "w-full" })}
        >
          Verify email
        </Link>
        <p className="text-body-sm text-muted-foreground">
          Walk-in without a booking? Go straight to reception. They can register you and issue a
          ticket.
        </p>
      </div>
    );
  }

  if (signaledId) {
    return (
      <div className="space-y-4">
        <Alert variant="success">
          <AlertDescription>
            Arrival noted. Please wait for reception to confirm you in person. Your queue number is
            issued only after that confirmation.
          </AlertDescription>
        </Alert>
        <Link href="/patient/track" className={buttonVariants({ size: "lg", className: "w-full" })}>
          Track my line after confirmation
        </Link>
        <p className="text-body-sm text-muted-foreground">
          Walk-in without a booking? Speak to reception at the desk.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <FormError message={error} />}
      <p className="text-body-md text-muted-foreground">
        This only signals that you are on site. It does not create a visit or ticket. Reception must
        confirm your arrival.
      </p>

      {appointments.length === 0 ? (
        <div className="space-y-3">
          <p className="text-body-md text-foreground">
            No booking for today on this account. Walk-ins: please go to reception.
          </p>
          <Link
            href="/patient/book"
            className={buttonVariants({ size: "lg", variant: "outline", className: "w-full" })}
          >
            Book a visit
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {appointments.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 p-4">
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
              <CareqButton
                type="button"
                disabled={loading}
                className="w-full"
                onClick={() => signal(a.id)}
              >
                {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
                I&apos;m here for this visit
              </CareqButton>
            </li>
          ))}
        </ul>
      )}

      <p className="text-body-sm text-muted-foreground">
        Walk-in without a booking? Reception can help at the front desk. No website account is
        required.
      </p>
    </div>
  );
}
