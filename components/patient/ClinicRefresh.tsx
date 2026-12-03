"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useBoundedPoll } from "@/lib/hooks/useBoundedPoll";

export function ClinicRefresh({ revision, brandOnly = false }: { revision: string; brandOnly?: boolean }) {
  const router = useRouter();
  const requested = useRef<string>();
  const { data } = useBoundedPoll<{ revision: string }>(brandOnly ? "/api/clinic/revision?scope=branding" : "/api/clinic/revision", {
    intervalMs: 30_000, maxBackoffMs: 120_000, requestTimeoutMs: 5_000,
  });
  useEffect(() => {
    if (!data || data.revision === revision) {
      requested.current = undefined;
      return;
    }
    if (requested.current === data.revision) return;
    requested.current = data.revision;
    router.refresh();
  }, [data, revision, router]);
  return null;
}
