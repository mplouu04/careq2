"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, LoadingState, FormError, FormLabel, CareqButton } from "@/components/careq";

type HourRow = {
  weekday: number;
  day_name: string;
  opens_local: string;
  closes_local: string;
  is_closed: boolean;
};

type Availability = {
  id: string;
  doctorName: string;
  serviceName: string | null;
  roomName: string | null;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
};

export function SchedulesModule() {
  const [hours, setHours] = useState<HourRow[] | null>(null);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/schedules");
    const body = (await res.json()) as {
      hours?: HourRow[];
      availability?: Availability[];
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? "Unable to load schedules");
    setHours(body.hours ?? []);
    setAvailability(body.availability ?? []);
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
        subtitle="Clinic operating hours and recent doctor availability windows from the live capacity model."
      />
      {error && <FormError message={error} />}
      {!hours && !error && <LoadingState label="Loading schedules…" />}

      {hours && (
        <form onSubmit={save} className="space-y-4">
          <h2 className="text-title-md text-foreground">Operating hours</h2>
          <div className="space-y-3">
            {hours.map((h) => (
              <div key={h.weekday} className="grid gap-3 border-b border-border py-3 sm:grid-cols-[8rem_1fr_1fr_auto]">
                <p className="text-body-sm font-medium text-foreground">{h.day_name}</p>
                <div>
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
                <div>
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
                <label className="flex items-end gap-2 pb-2 text-body-sm">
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

      <section>
        <h2 className="text-title-md text-foreground">Doctor availability</h2>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Read-only view of configured availability windows. Preferential patient requests never override assignment.
        </p>
        {availability.length === 0 ? (
          <p className="mt-4 text-body-sm text-muted-foreground">No doctor availability rows yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border">
            {availability.map((a) => (
              <li key={a.id} className="py-3 text-body-sm">
                <p className="font-medium text-foreground">{a.doctorName}</p>
                <p className="text-muted-foreground">
                  {new Date(a.startsAt).toLocaleString()} to {new Date(a.endsAt).toLocaleString()}
                  {a.serviceName ? ` · ${a.serviceName}` : ""}
                  {a.roomName ? ` · ${a.roomName}` : ""}
                  {a.isActive ? "" : " · inactive"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
