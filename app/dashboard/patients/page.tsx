import { requireReceptionPage } from "@/lib/reception/guard";
import { ReceptionPatients } from "@/components/staff/ReceptionPatients";

export default async function PatientsPage() {
  await requireReceptionPage();
  return <ReceptionPatients />;
}
