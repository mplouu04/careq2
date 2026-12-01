"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, FormError } from "@/components/careq";

export function ConsultationAction({ ticketId, status }: { ticketId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const completing = status === "with_doctor";
  if (!completing && status !== "called" && status !== "ready_for_doctor") return null;

  async function progress() {
    setBusy(true);
    setError("");
    setConfirm(false);
    try {
      const response = await fetch("/api/queue/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "progress", ticketId, expectedStatus: status, nextStatus: completing ? "completed" : "with_doctor" }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(body?.error ?? "Unable to update the consultation.");
        return;
      }
      startRefresh(() => router.refresh());
    } catch {
      setError("Unable to connect. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {error && <FormError message={error} />}
      <Button size="lg" disabled={busy || refreshing} onClick={() => completing ? setConfirm(true) : void progress()}>
        {busy || refreshing ? "Updating…" : completing ? "Complete visit" : "Start consultation"}
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Complete this visit?"
        description="The patient’s ticket will show that the consultation is complete."
        footer={<>
          <Button variant="outline" onClick={() => setConfirm(false)}>Keep open</Button>
          <Button onClick={() => void progress()}>Confirm completion</Button>
        </>}
      />
    </div>
  );
}
