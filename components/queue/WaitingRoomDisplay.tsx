"use client";

import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PublicDisplayPayload } from "@/lib/visits/public-display";

const CONNECTION_LABEL = {
  live: "Live",
  stale: "Reconnecting…",
  offline: "Disconnected",
  connecting: "Connecting…",
} as const;

/** Read from across a room: dark theme tokens, fluid type with a rem floor, ticket codes only (no PII). */
export function WaitingRoomDisplay() {
  const { data, connection, error } = useBoundedPoll<PublicDisplayPayload>(
    "/api/queue/public",
    { intervalMs: 4_000, pauseWhenHidden: true }
  );

  // Patients already with a nurse or doctor are not told to proceed; newest call is shown largest.
  const [latest, ...olderCalled] = (data?.called ?? [])
    .filter((t) => t.status === "called")
    .sort((a, b) => String(b.calledAt).localeCompare(String(a.calledAt)));
  // Two tile rows keep the board on one 1080p screen; the rest are counted, not dropped silently.
  const alsoCalled = olderCalled.slice(0, 5);
  const moreCalled = olderCalled.length - alsoCalled.length;
  const waiting = data?.waiting ?? [];
  const recent = data?.recent ?? [];

  return (
    <div className="theme-display min-h-screen w-full bg-background text-foreground flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border px-[clamp(1.5rem,3vw,4rem)] py-[clamp(1rem,2vh,2.5rem)]">
        <div className="flex items-baseline gap-[clamp(1rem,2vw,3rem)]">
          <span className="text-[clamp(1.25rem,0.75rem+1vw,2.5rem)] font-bold text-accent">CAREQ</span>
          <h1 className="text-[clamp(2rem,1rem+2.5vw,5rem)] font-semibold leading-tight">Now serving</h1>
        </div>
        <p className="flex items-center gap-2 text-[clamp(1rem,0.5rem+0.8vw,1.75rem)] text-muted-foreground">
          <span
            className={connection === "live" ? "h-3 w-3 rounded-full bg-accent" : "h-3 w-3 rounded-full border-2 border-muted-foreground"}
            aria-hidden
          />
          {CONNECTION_LABEL[connection as keyof typeof CONNECTION_LABEL] ?? "Connecting…"}
        </p>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-[clamp(1.5rem,3vw,4rem)] p-[clamp(1.5rem,3vw,4rem)]">
        <section aria-label="Called now" className="space-y-[clamp(1rem,2vh,2rem)]">
          {!latest ? (
            <p className="text-[clamp(1.5rem,1rem+1.5vw,3.5rem)] text-muted-foreground">
              No patients called yet.
            </p>
          ) : (
            <>
              <div className="rounded-lg bg-primary text-primary-foreground px-[clamp(1.5rem,3vw,4rem)] py-[clamp(1.25rem,3vh,3.5rem)]">
                <p className="text-[clamp(1.25rem,0.75rem+1.2vw,3rem)]">Please proceed</p>
                <p className="text-[clamp(4rem,2rem+6vw,14rem)] font-bold leading-none tabular-nums">
                  {latest.ticketCode}
                </p>
                <p className="mt-[0.5em] text-[clamp(1.5rem,1rem+1.5vw,4rem)] font-semibold">
                  {latest.destination ?? "Reception"}
                </p>
              </div>
              {alsoCalled.length > 0 && (
                <ul className="grid grid-cols-2 gap-[clamp(0.75rem,1.5vw,2rem)] text-[clamp(1.5rem,1rem+1.5vw,3.5rem)] xl:grid-cols-3">
                  {alsoCalled.map((t) => (
                    <li key={t.ticketCode} className="rounded-lg border-2 border-primary bg-card px-[0.6em] py-[0.4em]">
                      <span className="block font-bold tabular-nums">{t.ticketCode}</span>
                      <span className="block text-[0.55em] text-muted-foreground">
                        {t.destination ?? "Reception"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {moreCalled > 0 && (
                <p className="text-[clamp(1.25rem,0.75rem+1vw,2.5rem)] text-muted-foreground">
                  {moreCalled} more called. Ask at reception if your number is not shown.
                </p>
              )}
            </>
          )}
        </section>

        <section aria-label="Queue" className="space-y-[clamp(1.5rem,3vh,3rem)] text-[clamp(1.25rem,0.75rem+1vw,2.75rem)]">
          <div>
            <h2 className="mb-[0.5em] text-[0.75em] font-semibold text-muted-foreground">Waiting</h2>
            {waiting.length === 0 ? (
              <p className="text-muted-foreground">Queue is clear.</p>
            ) : (
              <ul className="divide-y divide-border border-y border-border">
                {waiting.map((t) => (
                  <li
                    key={t.ticketCode}
                    className="flex items-baseline justify-between gap-4 py-[0.3em] tabular-nums"
                  >
                    <span className="font-semibold">{t.ticketCode}</span>
                    <span className="text-[0.7em] text-muted-foreground">{t.destination ?? ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h2 className="mb-[0.5em] text-[0.75em] font-semibold text-muted-foreground">Recently called</h2>
            {recent.length === 0 ? (
              <p className="text-[0.8em] text-muted-foreground">None yet.</p>
            ) : (
              <ul className="flex flex-wrap gap-x-[1.25em] gap-y-[0.3em] text-[0.8em] text-muted-foreground tabular-nums">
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
        <footer role="status" className="bg-destructive px-8 py-4 text-center text-[clamp(1rem,0.5rem+1vw,2rem)] text-destructive-foreground">
          Display updates paused. Showing last known board when available.
        </footer>
      )}
    </div>
  );
}
