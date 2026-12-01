import { createServiceClient } from "@/lib/supabase/service";
import { listStaffQueueToday } from "@/lib/visits/queue-board";

export async function listDoctorQueueToday(doctorId: string) {
  const rows = await listStaffQueueToday({ doctorId });
  const visitIds = rows
    .filter((row) => row.status === "ready_for_doctor" || row.status === "with_doctor")
    .map((row) => row.visitId);
  if (!visitIds.length) return rows;

  const { data, error } = await createServiceClient().from("nursing_assessments")
    .select("visit_id")
    .eq("status", "completed")
    .in("visit_id", visitIds);
  if (error) throw error;
  const available = new Set(data.map((row) => row.visit_id));
  return rows.map((row) => ({ ...row, assessmentAvailable: available.has(row.visitId) }));
}
