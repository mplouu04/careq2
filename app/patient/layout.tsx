import Link from "next/link";
import { SkipToContent } from "@/components/layout/SkipToContent";

/** Patient portal shell: one task per screen, narrow column, no navigation to get lost in. */
export default function PatientLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <SkipToContent />
      <header className="careq-navbar">
        <div className="mx-auto flex h-14 max-w-patient items-center px-4">
          <Link href="/" className="inline-flex min-h-11 items-center text-title-md font-bold text-primary">
            CAREQ
          </Link>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-patient px-4 pb-12 pt-4 outline-none"
      >
        {children}
      </main>
    </div>
  );
}
