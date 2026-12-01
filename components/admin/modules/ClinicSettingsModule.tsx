"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, LoadingState, FormError } from "@/components/careq";

export function ClinicSettingsModule() {
  const [timezone, setTimezone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/overview");
        const body = (await res.json()) as { timezone?: string | null; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Unable to load clinic settings");
        setTimezone(body.timezone ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unable to load clinic settings");
      }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinic settings"
        subtitle="High-level clinic configuration. Desk operations remain with receptionists."
      />
      {error && <FormError message={error} />}
      {!timezone && !error && <LoadingState label="Loading clinic settings…" />}
      {timezone && (
        <dl className="space-y-4 text-body-sm">
          <div>
            <dt className="text-label-sm text-muted-foreground">Timezone</dt>
            <dd className="mt-1 text-foreground">{timezone}</dd>
            <dd className="mt-1 text-muted-foreground">
              Change timezone under{" "}
              <Link href="/admin/booking-settings" className="text-primary underline-offset-4 hover:underline">
                Booking settings
              </Link>
              .
            </dd>
          </div>
          <div>
            <dt className="text-label-sm text-muted-foreground">Operating hours</dt>
            <dd className="mt-1">
              <Link href="/admin/schedules" className="text-primary underline-offset-4 hover:underline">
                Manage in Schedules
              </Link>
            </dd>
          </div>
          <div>
            <dt className="text-label-sm text-muted-foreground">Read-only operations</dt>
            <dd className="mt-1">
              <Link href="/dashboard" className="text-primary underline-offset-4 hover:underline">
                Ops queue
              </Link>
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
