"use client";

import { useState } from "react";
import Link from "next/link";
import { CareqCard } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { StaffPatientPicker, type StaffPatientHit } from "@/components/staff/StaffPatientPicker";

/** Find or register a patient (email optional), then hand off to booking or arrival. */
export function ReceptionPatients() {
  const [patient, setPatient] = useState<{ id: string; label: string } | null>(null);
  const qs = patient
    ? `?${new URLSearchParams({ patient: patient.id, label: patient.label })}`
    : "";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-headline-md text-foreground">Patients</h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Search by patient number, name or phone. Register at the desk without an email.
        </p>
      </div>
      <CareqCard className="max-w-xl space-y-5 p-4 md:p-6">
        <StaffPatientPicker
          selectedId={patient?.id ?? ""}
          selectedLabel={patient?.label ?? ""}
          onSelect={(p: StaffPatientHit) => setPatient({
            id: p.id,
            label: p.patientNumber ? `${p.name} (${p.patientNumber})` : p.name,
          })}
          onClear={() => setPatient(null)}
        />
        {patient && (
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href={`/dashboard/appointments${qs}`}>Book or manage appointments</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/dashboard/arrivals${qs}`}>Confirm arrival</Link>
            </Button>
          </div>
        )}
      </CareqCard>
    </div>
  );
}
