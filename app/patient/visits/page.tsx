import { CareqCard, PageHeader } from "@/components/careq";
import { PatientVisitsView } from "@/components/patient/PatientVisitsView";

export default function PatientVisitsPage() {
  return (
    <>
      <PageHeader
        title="My visits"
        subtitle="Upcoming appointments and past visits on this verified account."
        backHref="/"
        backLabel="Home"
      />
      <CareqCard className="p-5 md:p-6">
        <PatientVisitsView />
      </CareqCard>
    </>
  );
}
