import { requireReceptionPage, patientFromSearch } from "@/lib/reception/guard";
import { ReceptionAppointments } from "@/components/staff/ReceptionAppointments";

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  await requireReceptionPage();
  return <ReceptionAppointments initialPatient={patientFromSearch(searchParams)} />;
}
