import { getClinicPublicInfoForRender } from "@/lib/clinic-public-render";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";

/** Screen pairing / access control deferred to CF-08 — local display stays open and sanitized. */
export default async function QueueScreenPage() {
  const clinic = await getClinicPublicInfoForRender();
  return <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />;
}
