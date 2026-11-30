import Link from "next/link";
import { Phone, Clock } from "lucide-react";
import { getClinicPublicInfo } from "@/lib/clinic-public";
import { cn } from "@/lib/utils";

type ClinicHelpStripProps = {
  className?: string;
  compact?: boolean;
};

/** Front-desk help: phone, hours, how it works. */
export function ClinicHelpStrip({ className, compact = false }: ClinicHelpStripProps) {
  const clinic = getClinicPublicInfo();

  return (
    <aside
      className={cn("rounded-lg bg-muted", compact ? "p-4" : "p-5", className)}
      aria-labelledby="help-heading"
    >
      <h2 id="help-heading" className="text-title-md text-foreground">
        Need help?
      </h2>
      <p className="mt-1 text-body-md text-muted-foreground">
        Call the front desk if you get stuck. Staff can help you book or check in.
      </p>
      <ul className="mt-2 space-y-1 text-body-md text-foreground">
        {clinic.phone ? (
          <li className="flex min-h-11 items-center gap-2">
            <Phone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <a
              href={`tel:${clinic.phone.replace(/\s/g, "")}`}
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
        <ol className="mt-3 list-decimal list-inside space-y-1 text-body-sm text-muted-foreground">
          <li>Book or check in with your phone and date of birth.</li>
          <li>Keep your booking code (APT… or WALK-…).</li>
          <li>Verify your email to follow your place in line.</li>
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
