"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BookingInventory } from "./BookingInventory";
import { PageHeader, LoadingState, FormError, FormLabel, CareqButton } from "@/components/careq";

type HourRow = {
  weekday: number;
  day_name: string;
  opens_local: string;
  closes_local: string;
  is_closed: boolean;
};

export function SchedulesModule() {
  const [hours, setHours] = useState<HourRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/schedules?view=hours");
    const body = (await res.json()) as {
      hours?: HourRow[];
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? "Unable to load schedules");
    setHours(body.hours ?? []);
  }

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load schedules"));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!hours || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hours: hours.filter((day) => day.is_closed || day.opens_local || day.closes_local)
            .map((day) => day.is_closed ? {
              ...day,
              opens_local: day.opens_local || "00:00",
              closes_local: day.closes_local || "00:00",
            } : day),
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Save failed");
      toast.success("Operating hours saved");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  function updateHour(weekday: number, patch: Partial<HourRow>) {
    setHours((prev) =>
      (prev ?? []).map((h) => (h.weekday === weekday ? { ...h, ...patch } : h))
    );
  }

  return (
    <div className="space-y-10">
      <PageHeader
        title="Schedules"
        subtitle="Manage clinic opening hours, doctor working windows and leave."
      />
      {error && <FormError message={error} />}
      {!hours && !error && <LoadingState label="Loading schedules…" />}

      {hours && (
        <form onSubmit={save} className="space-y-4">
          <h2 className="text-title-md text-foreground">Operating hours</h2>
          <div className="space-y-3">
            {hours.map((h) => (
              <div key={h.weekday} className="flex flex-wrap items-end gap-3 border-b border-border py-3">
                <p className="w-full self-start text-body-sm font-medium text-foreground lg:w-32">{h.day_name}</p>
                <div className="min-w-0 flex-1 basis-40">
                  <FormLabel htmlFor={`open-${h.weekday}`}>Opens</FormLabel>
                  <input
                    id={`open-${h.weekday}`}
                    type="time"
                    value={h.opens_local}
                    required={!h.is_closed && !!h.closes_local}
                    disabled={h.is_closed || busy}
                    onChange={(e) => updateHour(h.weekday, { opens_local: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-body-sm"
                  />
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <FormLabel htmlFor={`close-${h.weekday}`}>Closes</FormLabel>
                  <input
                    id={`close-${h.weekday}`}
                    type="time"
                    value={h.closes_local}
                    required={!h.is_closed && !!h.opens_local}
                    disabled={h.is_closed || busy}
                    onChange={(e) => updateHour(h.weekday, { closes_local: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-body-sm"
                  />
                </div>
                <label className="flex min-h-10 items-center gap-2 text-body-sm">
                  <input
                    type="checkbox"
                    checked={h.is_closed}
                    disabled={busy}
                    onChange={(e) => updateHour(h.weekday, { is_closed: e.target.checked })}
                    className="h-4 w-4"
                  />
                  Closed
                </label>
              </div>
            ))}
          </div>
          <CareqButton type="submit" disabled={busy}>Save hours</CareqButton>
        </form>
      )}

      <BookingInventory mode="doctors" />
    </div>
  );
}
