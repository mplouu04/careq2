import { getClinicPublicInfoForRender } from "@/lib/clinic-public-render";
import { WaitingRoomDisplay } from "@/components/queue/WaitingRoomDisplay";
import { canReadDisplay } from "@/lib/visits/display-access";
import { redirect } from "next/navigation";
import { z } from "zod";

export default async function QueueScreenPage({ params }: { params: { screenId: string } }) {
  if (!z.string().uuid().safeParse(params.screenId).success || !await canReadDisplay(params.screenId)) {
    redirect("/queue");
  }
  const clinic = await getClinicPublicInfoForRender();
  return <WaitingRoomDisplay clinicName={clinic.name} logoPath={clinic.logoPath} />;
}
