import { Suspense } from "react";
import { CareqCard, LoadingState, PageHeader } from "@/components/careq";
import { PatientVerifyFlow } from "@/components/patient/PatientVerifyFlow";

export default function PatientVerifyPage() {
  return (
    <>
      <PageHeader
        title="Verify your email"
        subtitle="A one-time code proves you control the address. Reception can help if you have no email."
        backHref="/"
        backLabel="Home"
      />
      <CareqCard className="p-5 md:p-6">
        <Suspense fallback={<LoadingState label="Loading…" className="py-2" />}>
          <PatientVerifyFlow />
        </Suspense>
      </CareqCard>
    </>
  );
}
