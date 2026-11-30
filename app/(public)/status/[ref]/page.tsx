import { redirect } from "next/navigation";

/** Ticket codes alone must not authorize private tracking. */
export default function StatusByRefPage() {
  redirect("/patient/track");
}
