import { redirect } from "next/navigation";

/** Legacy check-in retired — CF-04D arrival signal lives at /patient/here. */
export default function CheckinRedirectPage() {
  redirect("/patient/here");
}
