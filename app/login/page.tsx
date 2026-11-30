import { Suspense } from "react";
import Link from "next/link";
import { LoginForm } from "@/components/staff/LoginForm";
import { SkipToContent } from "@/components/layout/SkipToContent";
import { CareqCard, FormPageSkeleton, PageHeader } from "@/components/careq";

export default function LoginPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <SkipToContent />
      <header className="careq-navbar">
        <div className="mx-auto flex h-14 max-w-careq items-center px-4 md:px-6">
          <Link href="/" className="inline-flex min-h-11 items-center text-title-md font-bold text-primary">
            CAREQ
          </Link>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 px-4 pb-12 pt-8 md:pt-16 outline-none">
        <div className="mx-auto w-full max-w-sm">
          <PageHeader title="Staff sign-in" subtitle="Reception, nurses, doctors and administrators." />
          <CareqCard className="p-5 md:p-6">
            <Suspense fallback={<FormPageSkeleton />}>
              <LoginForm />
            </Suspense>
          </CareqCard>
          <p className="mt-6 text-body-sm text-muted-foreground">
            Patient?{" "}
            <Link href="/" className="text-primary underline underline-offset-4">
              Go to patient services
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
