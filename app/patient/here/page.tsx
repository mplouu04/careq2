import { CareqCard, PageHeader } from "@/components/careq";
import { PatientArriveFlow } from "@/components/patient/PatientArriveFlow";

export default function PatientHerePage() {
  return (
    <>
      <PageHeader
        title="I'm here"
        subtitle="Tell reception you have arrived. Staff confirm before a ticket is issued."
        backHref="/"
        backLabel="Home"
      />
      <CareqCard className="p-5 md:p-6">
        <PatientArriveFlow />
      </CareqCard>
    </>
  );
}
