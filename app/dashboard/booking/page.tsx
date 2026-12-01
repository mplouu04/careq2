import { redirect } from "next/navigation";
import { requireReceptionPage } from "@/lib/reception/guard";

export default async function StaffBookingPage() {
  await requireReceptionPage();
  redirect("/dashboard/appointments");
}
