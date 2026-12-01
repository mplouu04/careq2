import { getClinicPublicInfoForRender } from "@/lib/clinic-public-render";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";

/** Browser waiting-room TV — read-only sanitized public projection. */
export default async function QueueDisplayPage() {
  const clinic = await getClinicPublicInfoForRender();
  return <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />;
}
