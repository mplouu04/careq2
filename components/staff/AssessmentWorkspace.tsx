"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { LoadingState } from "@/components/careq";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NursingAssessmentForm } from "@/components/staff/NursingAssessmentForm";
import { AssessmentSummary } from "@/components/staff/AssessmentSummary";
import type { AssessmentPayload } from "@/lib/visits/assessment-fields";

export function AssessmentWorkspace({ initial: data }: { initial: AssessmentPayload }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [correcting, setCorrecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const visitId = data.visit_id;
  const a = data.assessment;
  const saved = (message: string) => {
    setNotice(message);
    setCorrecting(false);
    startRefresh(() => router.refresh());
  };

  return (
    <div className="space-y-4">
      {notice && (
        <Alert variant="success">
          <CheckCircle2 aria-hidden />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {refreshing ? (
        <LoadingState label="Refreshing assessment…" />
      ) : data.can_edit ? (
        <NursingAssessmentForm
          visitId={visitId}
          initial={a}
          mode="edit"
          savedAt={a?.status === "draft" ? a.updated_at : null}
          onSaved={saved}
          onDraftSaved={() => router.refresh()}
        />
      ) : correcting && a ? (
        <NursingAssessmentForm
          visitId={visitId}
          initial={a}
          mode="correct"
          onSaved={saved}
          onCancel={() => setCorrecting(false)}
        />
      ) : (
        <div className="rounded-lg border border-border bg-card p-4 md:p-6">
          {a ? (
            <AssessmentSummary
              a={a}
              action={
                data.can_correct && (
                  <Button type="button" variant="outline" onClick={() => setCorrecting(true)}>
                    Correct assessment
                  </Button>
                )
              }
            />
          ) : (
            <p className="text-body-md text-muted-foreground">No nursing assessment has been recorded yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
