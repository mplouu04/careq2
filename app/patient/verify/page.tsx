import { CareqCard, PageHeader } from "@/components/careq";
import { PatientVerifyFlow } from "@/components/patient/PatientVerifyFlow";

export default function PatientVerifyPage() {
  return (
    <>
      <PageHeader
        title="Verify your email"
        subtitle="Confirm your email to create or open your clinic profile. Clinic staff can also register you in person without an online account."
        backHref="/"
        backLabel="Home"
      />
      <CareqCard className="p-5 md:p-6">
        <PatientVerifyFlow />
      </CareqCard>
      <p className="mt-6 text-body-sm text-muted-foreground">
        No smartphone or email? Ask reception to register you at the clinic.
      </p>
    </>
  );
}
