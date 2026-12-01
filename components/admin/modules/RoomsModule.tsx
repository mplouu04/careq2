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

type Room = {
  id: string;
  room_code: string;
  display_name: string;
  is_active: boolean;
};

export function RoomsModule() {
  const [rows, setRows] = useState<Room[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/rooms");
    const body = (await res.json()) as { rooms?: Room[]; error?: string };
    if (!res.ok) throw new Error(body.error ?? "Unable to load rooms");
    setRows(body.rooms ?? []);
  }

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load rooms"));
  }, []);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch("/api/admin/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: String(fd.get("roomCode") ?? ""),
          displayName: String(fd.get("displayName") ?? ""),
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Save failed");
      toast.success("Room saved");
      e.currentTarget.reset();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(row: Room) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          roomCode: row.room_code,
          displayName: row.display_name,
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
      <PageHeader title="Rooms" subtitle="Physical rooms shown as destinations on the operational and waiting-room displays." />
      {error && <FormError message={error} />}
      {!rows && !error && <LoadingState label="Loading rooms…" />}
      {rows && (
        <div className="-mx-4 overflow-x-auto md:mx-0" role="region" aria-label="Rooms" tabIndex={0}>
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="border-b border-border text-label-sm text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-semibold">Code</th>
                <th scope="col" className="px-4 py-2 font-semibold">Display name</th>
                <th scope="col" className="px-4 py-2 font-semibold">Status</th>
                <th scope="col" className="px-4 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border">
                  <td className="px-4 py-3 font-medium">{r.room_code}</td>
                  <td className="px-4 py-3">{r.display_name}</td>
                  <td className="px-4 py-3">{r.is_active ? "Active" : "Inactive"}</td>
                  <td className="px-4 py-3">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void toggle(r)}>
                      {r.is_active ? "Deactivate" : "Activate"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={save} className="grid max-w-xl gap-4 sm:grid-cols-2">
        <h2 className="sm:col-span-2 text-title-md text-foreground">Add room</h2>
        <div>
          <FormLabel htmlFor="roomCode">Room code</FormLabel>
          <FormInput id="roomCode" name="roomCode" required placeholder="R1" />
        </div>
        <div>
          <FormLabel htmlFor="displayName">Display name</FormLabel>
          <FormInput id="displayName" name="displayName" required />
        </div>
        <div className="sm:col-span-2">
          <CareqButton type="submit" disabled={busy}>Save room</CareqButton>
        </div>
      </form>
    </div>
  );
}
