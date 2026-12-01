import { ClinicStatusBar } from "@/components/patient/ClinicStatusBar";
import { ClinicHelpStrip } from "@/components/patient/ClinicHelpStrip";
import { PatientTaskNav } from "@/components/patient/PatientTaskNav";
import { CareqPage } from "@/components/careq";
import { getClinicPublicInfo } from "@/lib/clinic-public";
import Image from "next/image";

export async function PatientHub() {
  const clinic = await getClinicPublicInfo();

  return (
    <CareqPage narrow className="space-y-6 py-6 md:py-10">
      <header>
        {clinic.logoPath && <Image src={clinic.logoPath} alt="" width={80} height={80} unoptimized className="mb-3 h-16 w-auto object-contain" />}
        <h1 className="text-headline-lg text-foreground">{clinic.name}</h1>
        <p className="mt-1 text-body-lg text-muted-foreground">What do you need today?</p>
      </header>

      <ClinicStatusBar />

      <PatientTaskNav />

      <p className="text-body-md text-muted-foreground">
        No website needed for care. Reception can book, check you in, and give you a ticket in
        person.
      </p>

      <ClinicHelpStrip />
    </CareqPage>
  );
}
