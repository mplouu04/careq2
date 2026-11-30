import { redirect } from "next/navigation";

export default function MyAppointmentsRedirectPage() {
  redirect("/patient/visits");
}
