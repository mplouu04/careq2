"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  PageHeader,
  LoadingState,
  FormError,
  FormLabel,
  FormInput,
  CareqButton,
} from "@/components/careq";
import { Button } from "@/components/ui/button";

type Service = {
  id: string;
  code: string;
  name: string;
  default_duration_minutes: number;
  requires_doctor: boolean;
  is_active: boolean;
};

export function ServicesModule() {
  const [rows, setRows] = useState<Service[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/services");
    const body = (await res.json()) as { services?: Service[]; error?: string };
    if (!res.ok) throw new Error(body.error ?? "Unable to load services");
    setRows(body.services ?? []);
  }

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load services"));
  }, []);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch("/api/admin/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: String(fd.get("code") ?? ""),
          name: String(fd.get("name") ?? ""),
          defaultDurationMinutes: Number(fd.get("duration") ?? 30),
          requiresDoctor: fd.get("requiresDoctor") === "on",
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Save failed");
      toast.success("Service saved");
      e.currentTarget.reset();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(row: Service) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          code: row.code,
          name: row.name,
          defaultDurationMinutes: row.default_duration_minutes,
          requiresDoctor: row.requires_doctor,
          isActive: !row.is_active,
        }),
      });
      if (!res.ok) throw new Error("Update failed");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Services"
        subtitle="Clinic services used for capacity slots, booking and walk-in arrival."
      />
      {error && <FormError message={error} />}
      {!rows && !error && <LoadingState label="Loading services…" />}
      {rows && (
        <div className="-mx-4 overflow-x-auto md:mx-0" role="region" aria-label="Services" tabIndex={0}>
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="border-b border-border text-label-sm text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-semibold">Code</th>
                <th scope="col" className="px-4 py-2 font-semibold">Name</th>
                <th scope="col" className="px-4 py-2 font-semibold">Duration</th>
                <th scope="col" className="px-4 py-2 font-semibold">Doctor</th>
                <th scope="col" className="px-4 py-2 font-semibold">Status</th>
                <th scope="col" className="px-4 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-border">
                  <td className="px-4 py-3 font-medium">{s.code}</td>
                  <td className="px-4 py-3">{s.name}</td>
                  <td className="px-4 py-3 tabular-nums">{s.default_duration_minutes} min</td>
                  <td className="px-4 py-3">{s.requires_doctor ? "Required" : "Optional"}</td>
                  <td className="px-4 py-3">{s.is_active ? "Active" : "Inactive"}</td>
                  <td className="px-4 py-3">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void toggle(s)}>
                      {s.is_active ? "Deactivate" : "Activate"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={save} className="grid max-w-xl gap-4 sm:grid-cols-2">
        <h2 className="sm:col-span-2 text-title-md text-foreground">Add service</h2>
        <div>
          <FormLabel htmlFor="code">Code</FormLabel>
          <FormInput id="code" name="code" required placeholder="GEN" />
        </div>
        <div>
          <FormLabel htmlFor="name">Name</FormLabel>
          <FormInput id="name" name="name" required />
        </div>
        <div>
          <FormLabel htmlFor="duration">Duration (minutes)</FormLabel>
          <FormInput id="duration" name="duration" type="number" min={5} max={480} defaultValue={30} required />
        </div>
        <label className="flex items-end gap-2 pb-3 text-body-sm">
          <input type="checkbox" name="requiresDoctor" className="h-4 w-4" />
          Requires doctor
        </label>
        <div className="sm:col-span-2">
          <CareqButton type="submit" disabled={busy}>Save service</CareqButton>
        </div>
      </form>
    </div>
  );
}
