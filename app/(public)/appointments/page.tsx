import { redirect } from "next/navigation";

/** Doctor-first public booking retired — clinic-first flow lives at /patient/book. */
export default function AppointmentsPage() {
  redirect("/patient/book");
}
