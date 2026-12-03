import { getClinicSnapshot } from "@/lib/clinic-snapshot";
import { ClinicRefresh } from "@/components/patient/ClinicRefresh";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";
import { canReadDisplay } from "@/lib/visits/display-access";
import { redirect } from "next/navigation";
import { z } from "zod";

export default async function QueueScreenPage({ params }: { params: Promise<{ screenId: string }> }) {
  const { screenId } = await params;
  if (!z.string().uuid().safeParse(screenId).success || !await canReadDisplay(screenId)) {
    redirect("/queue");
  }
  const { clinic, revision } = await getClinicSnapshot(true);
  return <>
    <ClinicRefresh revision={revision} brandOnly />
    <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />
  </>;
}
