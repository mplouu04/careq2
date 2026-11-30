import { redirect } from "next/navigation";

/** Legacy registration wizard retired — CF-04B verify/register at /patient/verify. */
export default function RegistrationRedirectPage() {
  redirect("/patient/verify");
}
