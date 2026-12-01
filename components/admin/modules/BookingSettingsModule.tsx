"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BookingInventory } from "./BookingInventory";
import {
  PageHeader,
  LoadingState,
  FormError,
  FormLabel,
  FormInput,
  CareqButton,
} from "@/components/careq";

type Settings = {
  timezone: string;
  auto_confirm_ordinary: boolean;
  min_lead_minutes: number;
  max_advance_days: number;
};

export function BookingSettingsModule() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/booking-settings");
        const body = (await res.json()) as { settings?: Settings; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Unable to load settings");
        setSettings(body.settings ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unable to load settings");
      }
    })();
  }, []);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!settings || busy) return;
    setBusy(true);
    try {
      const fd = new FormData(e.currentTarget);
      const payload = {
        timezone: String(fd.get("timezone") ?? settings.timezone),
        autoConfirmOrdinary: fd.get("autoConfirm") === "on",
        minLeadMinutes: Number(fd.get("minLead") ?? settings.min_lead_minutes),
        maxAdvanceDays: Number(fd.get("maxAdvance") ?? settings.max_advance_days),
      };
      const res = await fetch("/api/admin/booking-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Save failed");
      toast.success("Booking settings saved");
      setSettings({
        timezone: payload.timezone,
        auto_confirm_ordinary: payload.autoConfirmOrdinary,
        min_lead_minutes: payload.minLeadMinutes,
        max_advance_days: payload.maxAdvanceDays,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Booking settings"
        subtitle="Clinic-first capacity rules for ordinary appointments. Individual patient booking stays with reception or the patient portal."
      />
      {error && <FormError message={error} />}
      {!settings && !error && <LoadingState label="Loading booking settings…" />}
      {settings && (
        <form onSubmit={save} className="grid max-w-lg gap-4">
          <div>
            <FormLabel htmlFor="timezone">Timezone</FormLabel>
            <FormInput id="timezone" name="timezone" defaultValue={settings.timezone} required />
          </div>
          <div>
            <FormLabel htmlFor="minLead">Minimum lead time (minutes)</FormLabel>
            <FormInput
              id="minLead"
              name="minLead"
              type="number"
              min={0}
              max={1440}
              defaultValue={settings.min_lead_minutes}
              required
            />
          </div>
          <div>
            <FormLabel htmlFor="maxAdvance">Maximum advance days</FormLabel>
            <FormInput
              id="maxAdvance"
              name="maxAdvance"
              type="number"
              min={1}
              max={365}
              defaultValue={settings.max_advance_days}
              required
            />
          </div>
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              name="autoConfirm"
              defaultChecked={settings.auto_confirm_ordinary}
              className="h-4 w-4"
            />
            Auto-confirm ordinary bookings
          </label>
          <CareqButton type="submit" disabled={busy}>Save settings</CareqButton>
        </form>
      )}
      <BookingInventory mode="capacity" />
    </div>
  );
}
