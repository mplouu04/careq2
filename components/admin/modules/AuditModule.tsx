"use client";

import { useEffect, useState } from "react";
import { PageHeader, LoadingState, FormError } from "@/components/careq";

type Event = {
  id: number;
  action: string;
  entityTable: string;
  entityId: string | null;
  createdAt: string;
  actorName: string;
  actorEmail: string | null;
};

export function AuditModule() {
  const [events, setEvents] = useState<Event[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/audit");
        const body = (await res.json()) as { events?: Event[]; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Unable to load audit history");
        setEvents(body.events ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unable to load audit history");
      }
    })();
  }, []);

  return (
    <div>
      <PageHeader title="Audit history" subtitle="Recent verified staff actions from audit_events." />
      {error && <FormError message={error} />}
      {!events && !error && <LoadingState label="Loading audit history…" />}
      {events && events.length === 0 && (
        <p className="text-body-sm text-muted-foreground">No audit events yet.</p>
      )}
      {events && events.length > 0 && (
        <div className="-mx-4 overflow-x-auto md:mx-0" role="region" aria-label="Audit history" tabIndex={0}>
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="border-b border-border text-label-sm text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-semibold">When</th>
                <th scope="col" className="px-4 py-2 font-semibold">Actor</th>
                <th scope="col" className="px-4 py-2 font-semibold">Action</th>
                <th scope="col" className="px-4 py-2 font-semibold">Entity</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id} className="border-b border-border">
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                    {new Date(ev.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">{ev.actorName}</td>
                  <td className="px-4 py-3 font-medium">{ev.action}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {ev.entityTable}
                    {ev.entityId ? ` · ${ev.entityId.slice(0, 8)}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
