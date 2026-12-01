"use client";

import { useState } from "react";
import { createDisplayCode } from "@/app/queue/actions";
import { Button } from "@/components/ui/button";

export function DisplayPairingCode() {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <div className="space-y-2">
      <Button disabled={pending} onClick={async () => {
        setPending(true);
        setCode("");
        setError("");
        try {
          const result = await createDisplayCode();
          setCode(result.code ?? "");
          setError(result.error ?? "");
        } catch {
          setError("Unable to issue a pairing code.");
        } finally {
          setPending(false);
        }
      }}>Generate pairing code</Button>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {code && <p role="status" className="break-all font-mono">{code}</p>}
    </div>
  );
}
