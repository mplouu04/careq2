"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

type Counts = { appointments: number | null; signals: number | null; waiting: number | null };

const ymd = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

async function count<T>(url: string, pick: (body: T) => number): Promise<number | null> {
  try {
    const res = await fetch(url);
    return res.ok ? pick((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Overview is shortcuts + counts only; work happens on the dedicated pages. */
export function ReceptionOverview({ firstName }: { firstName: string }) {
  const [counts, setCounts] = useState<Counts>({ appointments: null, signals: null, waiting: null });

  useEffect(() => {
    const today = ymd();
    void Promise.all([
      count<{ appointments: unknown[] }>(
        `/api/appointments?from=${today}&to=${today}`,
        (b) => b.appointments.length
      ),
      count<{ signals: unknown[] }>("/api/visits/arrival", (b) => b.signals.length),
      count<{ tickets: Array<{ status: string }> }>(
        "/api/queue/staff",
        (b) => b.tickets.filter((t) => t.status === "waiting").length
      ),
    ]).then(([appointments, signals, waiting]) => setCounts({ appointments, signals, waiting }));
  }, []);

  const tiles = [
    { href: "/dashboard/arrivals", label: "Signaled arrivals", value: counts.signals, hint: "Confirm in person" },
    { href: "/dashboard/appointments", label: "Today's appointments", value: counts.appointments, hint: "Book, cancel, reschedule" },
    { href: "/dashboard/queue", label: "Waiting now", value: counts.waiting, hint: "Today's queue" },
    { href: "/dashboard/patients", label: "Patients", value: null, hint: "Find or register" },
  ];

  return (
    <div className="space-y-8">
      <div>
        <p className="text-label-md text-muted-foreground">Reception desk</p>
        <h1 className="mt-1 text-headline-lg text-foreground">Good to see you, {firstName}</h1>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {tiles.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              className="group flex min-h-28 flex-col justify-between rounded-lg border border-border bg-card p-5 transition-colors duration-micro hover:border-primary"
            >
              <span className="flex items-center justify-between text-title-md text-foreground">
                {t.label}
                <ArrowRight
                  className="h-5 w-5 text-muted-foreground transition-transform duration-micro group-hover:translate-x-1 group-hover:text-primary"
                  aria-hidden
                />
              </span>
              <span className="flex items-baseline justify-between gap-3">
                <span className="text-body-sm text-muted-foreground">{t.hint}</span>
                {t.value !== null && (
                  <span className="text-headline-lg tabular-nums text-primary">{t.value}</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
