import { getClinicPublicInfo } from "@/lib/clinic-public";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";

/** Browser waiting-room TV — read-only sanitized public projection. */
export default async function QueueDisplayPage() {
  const clinic = await getClinicPublicInfo();
  return <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />;
}
