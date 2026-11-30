import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ClinicStatusBar } from "@/components/patient/ClinicStatusBar";
import { ClinicHelpStrip } from "@/components/patient/ClinicHelpStrip";
import { CareqPage } from "@/components/careq";
import { getClinicPublicInfo } from "@/lib/clinic-public";

const TASKS = [
  {
    href: "/patient/book",
    title: "Book or manage a visit",
    detail: "Verify your email, then choose a time. First visits create your profile.",
  },
  {
    href: "/checkin",
    title: "I'm here",
    detail: "Check in with your booking code, or as a walk-in.",
  },
  {
    href: "/patient/track",
    title: "See my place in line",
    detail: "Follow your ticket after verifying your email.",
  },
] as const;

export function PatientHub() {
  const clinic = getClinicPublicInfo();

  return (
    <CareqPage narrow className="py-6 md:py-10 space-y-6">
      <header>
        <h1 className="text-headline-lg text-foreground">{clinic.name}</h1>
        <p className="mt-1 text-body-lg text-muted-foreground">What do you need today?</p>
      </header>

      <ClinicStatusBar />

      <nav aria-label="Patient tasks">
        <ul className="careq-card divide-y divide-border overflow-hidden">
          {TASKS.map((task) => (
            <li key={task.href}>
              <Link
                href={task.href}
                className="flex min-h-[4.5rem] items-center gap-4 px-4 py-3 transition-colors duration-micro hover:bg-muted md:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-title-md text-foreground">{task.title}</span>
                  <span className="block text-body-sm text-muted-foreground">{task.detail}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <ClinicHelpStrip />
    </CareqPage>
  );
}
