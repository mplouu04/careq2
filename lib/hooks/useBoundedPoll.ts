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

  const [data, setData] = useState<T | null>(null);
  const [connection, setConnection] = useState<PollConnection>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [requestCount, setRequestCount] = useState(0);

  const mounted = useRef(true);
  const inFlight = useRef(false);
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
    if (inFlight.current) {
      schedule(backoffRef.current);
      return;
    }

    inFlight.current = true;
    abortRef.current?.abort();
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
        throw new Error(res.status === 401 ? "Unauthorized" : "Update failed");
      }
      const body = (await res.json()) as T;
      if (!mounted.current || gen !== generationRef.current) return;
      setData(body);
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
      inFlight.current = false;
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

    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", onVis);
      clearTimer();
      abortRef.current?.abort();
      generationRef.current += 1;
    };
  }, [url, enabled, intervalMs, clearTimer]);

  return { data, connection, error, refresh, requestCount };
}
