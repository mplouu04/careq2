"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, LoadingState, FormError } from "@/components/careq";

type Room = { id: string; room_code: string; display_name: string; is_active: boolean };

export function DisplayModule() {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/rooms");
        const body = (await res.json()) as { rooms?: Room[]; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Unable to load rooms");
        setRooms((body.rooms ?? []).filter((r) => r.is_active));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unable to load display data");
      }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Display"
        subtitle="The waiting-room board uses the privacy-safe public queue projection. Destinations come from active rooms and services."
      />
      {error && <FormError message={error} />}
      <p className="text-body-sm text-muted-foreground">
        Open the live board:{" "}
        <Link href="/queue" target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">
          /queue
        </Link>
      </p>
      {!rooms && !error && <LoadingState label="Loading destinations…" />}
      {rooms && (
        <section>
          <h2 className="text-title-md text-foreground">Active room destinations</h2>
          {rooms.length === 0 ? (
            <p className="mt-2 text-body-sm text-muted-foreground">No active rooms. Add rooms under Rooms.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {rooms.map((r) => (
                <li key={r.id} className="py-3 text-body-sm">
                  <span className="font-medium text-foreground">{r.display_name}</span>
                  <span className="text-muted-foreground"> · {r.room_code}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
