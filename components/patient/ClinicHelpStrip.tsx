import { Phone } from "lucide-react";
import { getClinicPublicInfoForRender } from "@/lib/clinic-public-render";

export async function ClinicHelpStrip() {
  const clinic = await getClinicPublicInfoForRender();

  return (
    <aside
      className="rounded-lg bg-muted p-4 md:p-5"
      aria-labelledby="help-heading"
    >
      <h2 id="help-heading" className="text-title-md text-foreground">
        Prefer the front desk?
      </h2>
      <p className="mt-1 text-body-md text-muted-foreground">
        Reception can book, check you in, and issue your ticket. No email or smartphone required.
      </p>
      <ul className="mt-2 space-y-1 text-body-md text-foreground">
        {clinic.phone ? (
          <li className="flex min-h-11 items-center gap-2">
            <Phone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <a
              href={`tel:${clinic.phone.replace(/[^\d+]/g, "")}`}
              className="font-semibold text-primary underline underline-offset-4"
            >
              {clinic.phone}
            </a>
          </li>
        ) : null}
      </ul>
    </aside>
  );
}
