import Link from "next/link";
import { Phone, Clock } from "lucide-react";
import { getClinicPublicInfo } from "@/lib/clinic-public";
import { cn } from "@/lib/utils";

type ClinicHelpStripProps = {
  className?: string;
  compact?: boolean;
};

/** Front-desk help: phone, hours, how it works without a website. */
export async function ClinicHelpStrip({ className, compact = false }: ClinicHelpStripProps) {
  const clinic = await getClinicPublicInfo();

  return (
    <aside
      className={cn("rounded-lg bg-muted", compact ? "p-4" : "p-5", className)}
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
        <li className="flex items-start gap-2">
          <Clock className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">{clinic.hoursLabel}</span>
        </li>
      </ul>
      {!compact && (
        <ol className="mt-3 list-inside list-decimal space-y-1 text-body-sm text-muted-foreground">
          <li>Book a time online, or ask reception to book for you.</li>
          <li>When you arrive, tell reception you are here.</li>
          <li>Your queue number is issued after staff confirm arrival.</li>
        </ol>
      )}
      <p className="pt-3 text-body-sm text-muted-foreground">
        <Link href="/privacy" className="text-primary underline underline-offset-4">
          Privacy
        </Link>
        {" · "}
        <Link href="/terms" className="text-primary underline underline-offset-4">
          Terms
        </Link>
      </p>
    </aside>
  );
}
