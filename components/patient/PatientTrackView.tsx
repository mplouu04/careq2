"use client";

import Link from "next/link";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PatientTrackPayload } from "@/lib/visits/tracking";
import { FormError, FormHelperText } from "@/components/careq";

type TrackResponse =
  | { empty: true; message: string }
  | { empty: false; track: PatientTrackPayload };

export function PatientTrackView() {
  const { data, connection, error, requestCount } = useBoundedPoll<TrackResponse>(
    "/api/patient/track",
    { intervalMs: 5_000, pauseWhenHidden: true }
  );

  if (!data && connection === "connecting") {
    return <p className="text-body-md text-on-surface-variant">Checking your place…</p>;
  }

  if (error === "Unauthorized" || (data === null && connection === "offline")) {
    return (
      <div className="space-y-4">
        <p className="text-body-md text-on-surface">
          Verify your email to see your ticket. Reception and the waiting-room display also show
          your number.
        </p>
        <Link
          href="/patient/verify"
          className="inline-flex w-full min-h-[44px] items-center justify-center rounded-xl bg-primary px-4 text-label-md text-primary-foreground"
        >
          Verify email
        </Link>
      </div>
    );
  }

  if (data?.empty) {
    return (
      <div className="space-y-3">
        <p className="text-body-md text-on-surface">{data.message}</p>
        <FormHelperText>
          Connection: {connection}
          {requestCount > 0 ? ` · updates ${requestCount}` : ""}
        </FormHelperText>
      </div>
    );
  }

  const track = data?.track;
  if (!track) {
    return error ? <FormError message={error} /> : null;
  }

  return (
    <div className="space-y-6" aria-live="polite">
      {(connection === "stale" || connection === "offline") && (
        <FormError
          message={
            connection === "offline"
              ? "Updates paused — reconnecting…"
              : "Connection is slow; showing last known status."
          }
        />
      )}
      <div className="text-center space-y-2">
        <p className="text-label-md uppercase tracking-wide text-on-surface-variant">
          Your ticket
        </p>
        <p className="text-display-md font-bold text-primary tracking-tight tabular-nums">
          {track.ticketCode}
        </p>
        <p className="text-headline-sm font-semibold text-on-surface">{track.statusLabel}</p>
      </div>

      {track.patientsAheadLabel && (
        <p className="text-center text-title-md text-on-surface">{track.patientsAheadLabel}</p>
      )}

      {track.destination && (
        <p className="text-center text-body-md text-on-surface-variant">
          Destination: {track.destination}
        </p>
      )}

      <p className="text-center text-body-lg text-on-surface font-medium">{track.nextAction}</p>

      <FormHelperText className="text-center">
        {connection === "live" ? "Live updates on" : `Status: ${connection}`}
        {" · "}
        updates sent {requestCount}
      </FormHelperText>
    </div>
  );
}
