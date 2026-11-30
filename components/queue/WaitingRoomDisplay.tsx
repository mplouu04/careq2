"use client";

import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PublicDisplayPayload } from "@/lib/visits/public-display";

export function WaitingRoomDisplay() {
  const { data, connection, error, requestCount } = useBoundedPoll<PublicDisplayPayload>(
    "/api/queue/public",
    { intervalMs: 4_000, pauseWhenHidden: true }
  );

  const called = data?.called ?? [];
  const waiting = data?.waiting ?? [];
  const recent = data?.recent ?? [];

  return (
    <div className="min-h-screen w-full bg-slate-950 text-white flex flex-col">
      <header className="px-8 py-6 flex items-end justify-between border-b border-white/10">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-white/60">CAREQ</p>
          <h1 className="text-4xl md:text-5xl font-semibold tracking-tight">Now serving</h1>
        </div>
        <p className="text-sm text-white/50" aria-live="polite">
          {connection === "live"
            ? "Live"
            : connection === "stale"
              ? "Reconnecting…"
              : connection === "offline"
                ? "Disconnected"
                : "Connecting…"}
          {requestCount > 0 ? ` · ${requestCount}` : ""}
        </p>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-8 p-8">
        <section className="space-y-6">
          {called.length === 0 ? (
            <p className="text-2xl text-white/50">No patients called yet.</p>
          ) : (
            called.map((t) => (
              <div
                key={`${t.ticketCode}-${t.status}`}
                className="rounded-3xl bg-blue-600 px-10 py-12 shadow-2xl"
              >
                <p className="text-xl uppercase tracking-wide text-blue-100">Please proceed</p>
                <p className="text-7xl md:text-8xl font-bold tabular-nums mt-2">{t.ticketCode}</p>
                <p className="text-3xl mt-4 text-blue-50">
                  {t.destination ? t.destination : "Reception"}
                </p>
              </div>
            ))
          )}
        </section>

        <section className="space-y-8">
          <div>
            <h2 className="text-2xl font-semibold mb-4 text-white/80">Waiting</h2>
            {waiting.length === 0 ? (
              <p className="text-white/40">Queue is clear.</p>
            ) : (
              <ul className="space-y-3">
                {waiting.map((t) => (
                  <li
                    key={t.ticketCode}
                    className="flex justify-between rounded-2xl bg-white/5 px-5 py-4 text-2xl tabular-nums"
                  >
                    <span>{t.ticketCode}</span>
                    <span className="text-white/50 text-lg">{t.destination ?? ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h2 className="text-2xl font-semibold mb-4 text-white/80">Recent</h2>
            {recent.length === 0 ? (
              <p className="text-white/40">—</p>
            ) : (
              <ul className="space-y-2 text-xl text-white/70 tabular-nums">
                {recent.map((t) => (
                  <li key={`r-${t.ticketCode}`}>
                    {t.ticketCode}
                    {t.destination ? ` → ${t.destination}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>

      {error && connection === "offline" && (
        <footer className="px-8 py-4 bg-red-900/80 text-center text-lg">
          Display updates paused. Showing last known board when available.
        </footer>
      )}
    </div>
  );
}
