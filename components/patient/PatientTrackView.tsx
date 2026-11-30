"use client";

import Link from "next/link";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PatientTrackPayload } from "@/lib/visits/tracking";
import { FormError, FormHelperText, FormWarning, LoadingState } from "@/components/careq";
import { buttonVariants } from "@/components/ui/button";

type TrackResponse =
  | { empty: true; message: string }
  | { empty: false; track: PatientTrackPayload };

export function PatientTrackView() {
  const { data, connection, error } = useBoundedPoll<TrackResponse>(
    "/api/patient/track",
    { intervalMs: 5_000, pauseWhenHidden: true }
  );

  if (!data && connection === "connecting") {
    return <LoadingState label="Checking your place…" className="py-2" />;
  }

  if (error === "Unauthorized" || (data === null && connection === "offline")) {
    return (
      <div className="space-y-4">
        <p className="text-body-md text-foreground">
          Verify your email to see your ticket. Reception and the waiting-room display also show
          your number.
        </p>
        <Link href="/patient/verify" className={buttonVariants({ size: "lg", className: "w-full" })}>
          Verify email
        </Link>
      </div>
    );
  }

  if (data?.empty) {
    return <p className="text-body-md text-foreground">{data.message}</p>;
  }

  const track = data?.track;
  if (!track) {
    return error ? <FormError message={error} /> : null;
  }

  return (
    <div className="space-y-5">
      {(connection === "stale" || connection === "offline") && (
        <FormWarning>
          {connection === "offline"
            ? "Updates paused. Reconnecting…"
            : "Connection is slow. Showing the last known status."}
        </FormWarning>
      )}
      {/* Only the patient-facing status is live; the connection line below is not announced. */}
      <div aria-live="polite" className="space-y-4">
        <div className="text-center">
          <p className="text-body-sm text-muted-foreground">Your ticket</p>
          <p className="text-display-lg text-primary tabular-nums">{track.ticketCode}</p>
          <p className="mt-1 text-headline-sm text-foreground">{track.statusLabel}</p>
        </div>

        {track.patientsAheadLabel && (
          <p className="text-center text-title-md text-foreground">{track.patientsAheadLabel}</p>
        )}

        {track.destination && (
          <p className="text-center text-body-md text-muted-foreground">
            Go to: <span className="font-semibold text-foreground">{track.destination}</span>
          </p>
        )}

        <p className="rounded-md bg-accent px-4 py-3 text-center text-body-lg font-medium text-accent-foreground">
          {track.nextAction}
        </p>
      </div>

      <FormHelperText className="text-center">
        {connection === "live" ? "Updates automatically" : `Connection: ${connection}`}
      </FormHelperText>
    </div>
  );
}
