import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CareqCard } from "@/components/careq";
import { PatientVerifyFlow } from "@/components/patient/PatientVerifyFlow";

export default function PatientVerifyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="px-margin-mobile md:px-margin-desktop py-5 flex items-center justify-between max-w-careq mx-auto w-full">
        <Link href="/" className="text-headline-md font-bold text-primary">
          CAREQ
        </Link>
        <Link
          href="/"
          className="text-body-sm text-on-surface-variant hover:text-primary flex items-center gap-1 min-h-[44px]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Home
        </Link>
      </header>

      <main className="flex-1 flex items-start justify-center px-margin-mobile md:px-margin-desktop pb-12 pt-4">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <h1 className="text-headline-lg font-bold text-on-surface tracking-tight">
              Verify your email
            </h1>
            <p className="text-body-md text-on-surface-variant mt-2">
              Confirm your email to create or open your clinic profile. Clinic staff can also
              register you in person without an online account.
            </p>
          </div>
          <CareqCard className="p-6 md:p-8 border-t-4 border-t-primary">
            <PatientVerifyFlow />
          </CareqCard>
          <p className="text-center text-body-sm text-on-surface-variant mt-6">
            No smartphone or email? Ask reception to register you at the clinic.
          </p>
        </div>
      </main>
    </div>
  );
}
