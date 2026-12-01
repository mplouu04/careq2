import { getClinicPublicInfo } from "@/lib/clinic-public";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";

/** Screen pairing / access control deferred to CF-08 — local display stays open and sanitized. */
export default async function QueueScreenPage() {
  const clinic = await getClinicPublicInfo();
  return <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />;
}
