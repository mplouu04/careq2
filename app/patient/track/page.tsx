import { CareqCard, PageHeader } from "@/components/careq";
import { PatientTrackView } from "@/components/patient/PatientTrackView";

export default function PatientTrackPage() {
  return (
    <>
      <PageHeader
        title="Your visit"
        subtitle="Follow your ticket here. Staff still call you on the waiting-room display."
        backHref="/"
        backLabel="Home"
      />
      <CareqCard className="p-5 md:p-6">
        <PatientTrackView />
      </CareqCard>
    </>
  );
}
