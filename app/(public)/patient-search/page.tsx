import { redirect } from "next/navigation";

/** Legacy DOB+phone lookup retired — use email verification. */
export default function PatientSearchRedirectPage() {
  redirect("/patient/verify");
}
