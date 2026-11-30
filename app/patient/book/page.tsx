import { CareqCard, PageHeader } from "@/components/careq";
import { PatientBookingFlow } from "@/components/patient/PatientBookingFlow";

export default function PatientBookPage() {
  return (
    <>
      <PageHeader
        title="Book a visit"
        subtitle="Choose a clinic time that works for you. You do not need to pick a doctor."
        backHref="/patient/verify"
        backLabel="Account"
      />
      <CareqCard className="p-5 md:p-6">
        <PatientBookingFlow />
      </CareqCard>
    </>
  );
}
