"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type PollConnection = "connecting" | "live" | "stale" | "offline";

type Options = {
  /** Base poll interval while the tab is visible. */
  intervalMs?: number;
  /** Cap for exponential backoff after failures. */
  maxBackoffMs?: number;
  /** Pause polling while document.hidden (still refresh on resume). */
  pauseWhenHidden?: boolean;
  enabled?: boolean;
  requestTimeoutMs?: number;
};

/**
 * Single-flight HTTP polling with abort-on-unmount, backoff, stale-guard,
 * and visibility-aware refresh. No overlapping requests.
 */
export function useBoundedPoll<T>(
  url: string,
  options?: Options
): {
  data: T | null;
  connection: PollConnection;
  error: string | null;
  refresh: () => void;
  requestCount: number;
} {
  const intervalMs = options?.intervalMs ?? 5_000;
  const maxBackoffMs = options?.maxBackoffMs ?? 30_000;
  const pauseWhenHidden = options?.pauseWhenHidden ?? true;
  const enabled = options?.enabled ?? true;
  const requestTimeoutMs = options?.requestTimeoutMs;

  const [snapshot, setSnapshot] = useState<{ url: string; data: T } | null>(null);
  const [connection, setConnection] = useState<PollConnection>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [requestCount, setRequestCount] = useState(0);

  const mounted = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffRef = useRef(intervalMs);
  const generationRef = useRef(0);
  const lastOkAt = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback(
    (delay: number) => {
      clearTimer();
      if (!mounted.current || !enabled) return;
      timerRef.current = setTimeout(() => {
        void tickRef.current();
      }, delay);
    },
    [clearTimer, enabled]
  );

  const tickRef = useRef<() => Promise<void>>(async () => {});

  tickRef.current = async () => {
    if (!mounted.current || !enabled) return;
    if (pauseWhenHidden && typeof document !== "undefined" && document.hidden) {
      schedule(intervalMs);
      return;
    }
    if (abortRef.current) {
      schedule(backoffRef.current);
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;
    const gen = ++generationRef.current;

    setRequestCount((n) => n + 1);
    let timedOut = false;
    const deadline = requestTimeoutMs && setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, requestTimeoutMs);
    try {
      const res = await fetch(url, {
        signal: ac.signal,
        cache: "no-store",
        headers: { "x-careq-patient": "1" },
      });
      if (!mounted.current || gen !== generationRef.current) return;
      if (!res.ok) {
        const unauthorized = res.status === 401 || res.status === 403;
        if (unauthorized) {
          setSnapshot(null);
          lastOkAt.current = 0;
        }
        throw new Error(unauthorized ? "Unauthorized" : "Update failed");
      }
      const body = (await res.json()) as T;
      if (!mounted.current || gen !== generationRef.current) return;
      setSnapshot({ url, data: body });
      setError(null);
      setConnection("live");
      lastOkAt.current = Date.now();
      backoffRef.current = intervalMs;
      schedule(intervalMs);
    } catch (e) {
      if (!mounted.current || (!timedOut && e instanceof DOMException && e.name === "AbortError")) {
        return;
      }
      if (gen !== generationRef.current) return;
      setError(e instanceof Error ? e.message : "Update failed");
      const stale = lastOkAt.current > 0 && Date.now() - lastOkAt.current < 60_000;
      setConnection(stale ? "stale" : "offline");
      backoffRef.current = Math.min(maxBackoffMs, backoffRef.current * 2);
      schedule(backoffRef.current);
    } finally {
      if (deadline) clearTimeout(deadline);
      if (abortRef.current === ac) abortRef.current = null;
    }
  };

  const refresh = useCallback(() => {
    backoffRef.current = intervalMs;
    void tickRef.current();
  }, [intervalMs]);

  useEffect(() => {
    mounted.current = true;
    if (!enabled) {
      clearTimer();
      return;
    }
    void tickRef.current();

    const onVis = () => {
      if (!document.hidden) {
        backoffRef.current = intervalMs;
        void tickRef.current();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onVis);
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) onVis(); };
    window.addEventListener("pageshow", onPageShow);

    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onVis);
      window.removeEventListener("pageshow", onPageShow);
      clearTimer();
      abortRef.current?.abort();
      abortRef.current = null;
      generationRef.current += 1;
    };
  }, [url, enabled, intervalMs, clearTimer]);

  return { data: enabled && snapshot?.url === url ? snapshot.data : null, connection, error, refresh, requestCount };
}
