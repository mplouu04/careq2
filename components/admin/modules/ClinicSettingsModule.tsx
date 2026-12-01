"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, LoadingState, FormError, CareqCard } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Branding = { name: string; email: string | null; phone: string | null; address: string | null; logoPath: string | null };
const fields = [
  { key: "name", label: "Clinic name", type: "text" },
  { key: "email", label: "Clinic email", type: "email" },
  { key: "phone", label: "Clinic contact number", type: "tel" },
  { key: "address", label: "Physical address", type: "text" },
  { key: "logoPath", label: "Logo path", type: "text" },
] as const;

export function ClinicSettingsModule() {
  const [timezone, setTimezone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [branding, setBranding] = useState<Branding | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [res, brandingRes] = await Promise.all([fetch("/api/admin/overview"), fetch("/api/admin/clinic-settings")]);
        const body = (await res.json()) as { timezone?: string | null; error?: string };
        const clinic = (await brandingRes.json()) as { branding?: Branding; error?: string };
        if (!brandingRes.ok || !clinic.branding) throw new Error(clinic.error ?? "Unable to load clinic branding.");
        setBranding(clinic.branding);
        if (!res.ok) throw new Error(body.error ?? "Unable to load clinic settings");
        setTimezone(body.timezone ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unable to load clinic settings");
      }
    })();
  }, []);

  async function save(values: Branding) {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await fetch("/api/admin/clinic-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const result = (await res.json()) as { branding?: Branding; error?: string };
      if (!res.ok || !result.branding) throw new Error(result.error ?? "Unable to save clinic branding.");
      setBranding(result.branding);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save clinic branding.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinic settings"
        subtitle="High-level clinic configuration. Desk operations remain with receptionists."
      />
      {error && <FormError message={error} />}
      {!branding && !error && <LoadingState label="Loading clinic settings…" />}
      {branding && (
        <CareqCard className="max-w-2xl p-5">
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(branding); }}>
            <h2 className="text-title-md font-semibold">Clinic branding</h2>
            {fields.map(({ key, label, type }) => (
              <label key={key} className="block space-y-1 text-label-md">
                <span>{label}</span>
                <Input
                  type={type}
                  required={key === "name"}
                  value={branding[key] ?? ""}
                  placeholder={key === "logoPath" ? "/clinic-logo.png" : undefined}
                  disabled={saving}
                  onChange={(event) => {
                    setSaved(false);
                    const value = event.target.value;
                    setBranding({ ...branding, [key]: key === "name" ? value : value || null });
                  }}
                />
              </label>
            ))}
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save clinic branding"}</Button>
            {saved && <p role="status" className="text-body-sm text-success">Clinic branding saved.</p>}
          </form>
        </CareqCard>
      )}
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
