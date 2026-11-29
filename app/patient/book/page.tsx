import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CareqCard } from "@/components/careq";
import { PatientBookingFlow } from "@/components/patient/PatientBookingFlow";

export default function PatientBookPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="px-margin-mobile md:px-margin-desktop py-5 flex items-center justify-between max-w-careq mx-auto w-full">
        <Link href="/" className="text-headline-md font-bold text-primary">
          CAREQ
        </Link>
        <Link
          href="/patient/verify"
          className="text-body-sm text-on-surface-variant hover:text-primary flex items-center gap-1 min-h-[44px]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Account
        </Link>
      </header>

      <main className="flex-1 flex items-start justify-center px-margin-mobile md:px-margin-desktop pb-12 pt-4">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <h1 className="text-headline-lg font-bold text-on-surface tracking-tight">
              Book a visit
            </h1>
            <p className="text-body-md text-on-surface-variant mt-2">
              Choose a clinic time that works for you. You do not need to pick a doctor.
            </p>
          </div>
          <CareqCard className="p-6 md:p-8 border-t-4 border-t-primary">
            <PatientBookingFlow />
          </CareqCard>
        </div>
      </main>
    </div>
  );
}
