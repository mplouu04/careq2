import { redirect } from "next/navigation";

/** Legacy phone lookup retired — patients manage appointments after verify at /patient/book. */
export default function MyAppointmentsPage() {
  redirect("/patient/book");
}
