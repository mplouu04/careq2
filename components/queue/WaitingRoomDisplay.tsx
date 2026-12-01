"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";
import type { PublicDisplayPayload } from "@/lib/visits/public-display";

const CONNECTION_LABEL = {
  live: "Live updates",
  stale: "Updates delayed",
  offline: "Disconnected",
  connecting: "Connecting…",
};

const CALLS_PER_PAGE = 4;
const PAGE_INTERVAL_MS = 8_000;

export function WaitingRoomDisplay({ clinicName, logoPath }: { clinicName: string; logoPath: string | null }) {
  const { data, connection } = useBoundedPoll<PublicDisplayPayload>(
    "/api/queue/public",
    { intervalMs: 4_000, requestTimeoutMs: 10_000, pauseWhenHidden: true }
  );
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const live = connection === "live";

  // Only patients still being summoned should be directed to a room.
  const [latest, ...otherCalls] = (live ? data?.called ?? [] : [])
    .filter((ticket) => ticket.status === "called")
    .sort((a, b) => (Date.parse(b.calledAt ?? "") || 0) - (Date.parse(a.calledAt ?? "") || 0)
      || b.sequenceNo - a.sequenceNo);
  const pageCount = Math.max(1, Math.ceil(otherCalls.length / CALLS_PER_PAGE));
  const currentPage = page % pageCount;
  const visibleCalls = otherCalls.slice(currentPage * CALLS_PER_PAGE, (currentPage + 1) * CALLS_PER_PAGE);
  const waiting = live ? data?.waiting ?? [] : [];

  useEffect(() => {
    if (paused || pageCount === 1) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setPage((previous) => (previous + 1) % pageCount);
    }, PAGE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [pageCount, paused]);

  return (
    <div className="theme-display bg-background text-foreground">
      <div className="display-frame">
        <header className="display-header">
          <div className="display-heading">
            {logoPath && <Image src={logoPath} alt="" width={80} height={80} unoptimized className="h-[1.5em] w-auto object-contain" />}
            <span className="font-bold text-primary">CareQ</span>
            <h1 className="font-semibold">Now serving</h1>
            <span className="break-words text-muted-foreground">{clinicName}</span>
          </div>
          <p role="status" className={live ? "text-primary" : "text-muted-foreground"}>
            {CONNECTION_LABEL[connection]}
          </p>
        </header>

        <main className="display-board" data-live={live}>
          <section aria-labelledby="display-latest" className="display-call bg-card">
            <h2 id="display-latest" className="display-section-heading">Latest call</h2>
            <div aria-live="polite" aria-atomic="true">
              {latest ? (
                <>
                  <p className="display-ticket font-bold tabular-nums text-primary">{latest.ticketCode}</p>
                  <p className="display-destination font-semibold" data-long={(latest.destination?.length ?? 0) > 48}>
                    {latest.destination ?? "Ask reception for directions"}
                  </p>
                </>
              ) : (
                <p className="display-empty text-muted-foreground">
                  {live ? "No active calls." : connection === "connecting" ? "Loading tickets…" : "Ticket updates are temporarily unavailable."}
                </p>
              )}
            </div>
          </section>

          {live && <div className="display-worklist">
            <section aria-labelledby="display-other">
              <h2 id="display-other" className="display-section-heading">Other active calls</h2>
              {visibleCalls.length ? (
                <ul className="display-other-calls">
                  {visibleCalls.map((ticket) => (
                    <li key={ticket.ticketCode}>
                      <p className="display-other-ticket font-semibold tabular-nums">{ticket.ticketCode}</p>
                      <p className="text-muted-foreground" data-long={(ticket.destination?.length ?? 0) > 48}>
                        {ticket.destination ?? "Ask reception"}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : <p className="display-note text-muted-foreground">No other active calls.</p>}
              {pageCount > 1 && (
                <div className="display-rotation text-muted-foreground">
                  <p>{otherCalls.length} calls, page {currentPage + 1} of {pageCount}</p>
                  <button type="button" className="text-primary underline underline-offset-4" onClick={() => setPaused((value) => !value)}>
                    {paused ? "Resume rotation" : "Pause rotation"}
                  </button>
                </div>
              )}
            </section>

            <section aria-labelledby="display-waiting">
              <h2 id="display-waiting" className="display-section-heading">Waiting ticket preview</h2>
              {waiting.length ? (
                <ul className="display-waiting font-semibold tabular-nums">
                  {waiting.map((ticket) => <li key={ticket.ticketCode}>{ticket.ticketCode}</li>)}
                </ul>
              ) : <p className="display-note text-muted-foreground">No waiting tickets.</p>}
            </section>
          </div>}
        </main>

        <footer className="display-footer text-muted-foreground">
          {live ? "Keep your ticket and listen for your number. Calls can be made out of sequence." : "Please listen for announcements or ask reception."}
        </footer>
      </div>
    </div>
  );
}
