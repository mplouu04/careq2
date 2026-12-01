import { getClinicPublicInfoForRender } from "@/lib/clinic-public-render";
import { Suspense } from "react";
import { CareqCard, LoadingState, PageHeader } from "@/components/careq";
import { PatientBookingFlow } from "@/components/patient/PatientBookingFlow";

export default async function PatientBookPage() {
  const clinic = await getClinicPublicInfoForRender();
  return (
    <>
      <PageHeader
        title="Book a visit"
        subtitle="Choose a clinic time that works for you. You do not need to pick a doctor."
        backHref="/"
        backLabel="Home"
      />
      <CareqCard className="p-5 md:p-6">
        <Suspense fallback={<LoadingState label="Loading…" className="py-2" />}>
          <PatientBookingFlow clinic={{ name: clinic.name, email: clinic.email, phone: clinic.phone, address: clinic.address }} />
        </Suspense>
      </CareqCard>
    </>
  );
}
