"use client";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { FormError, FormField, FormInput, FormLabel } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type StaffPatientHit = {
  id: string;
  name: string;
  dateOfBirth: string;
  phone: string | null;
};

type Props = {
  selectedId: string;
  selectedLabel: string;
  onSelect: (patient: StaffPatientHit) => void;
  onClear?: () => void;
  allowRegister?: boolean;
};

/**
 * Search + select patient for desk flows. Optional staff-assisted registration
 * (email not required).
 */
export function StaffPatientPicker({
  selectedId,
  selectedLabel,
  onSelect,
  onClear,
  allowRegister = true,
}: Props) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<StaffPatientHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [regLoading, setRegLoading] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    if (q.trim().length < 2) {
      setError("Enter at least 2 characters.");
      return;
    }
    const res = await fetch(`/api/staff/patients/search?q=${encodeURIComponent(q.trim())}`);
    if (!res.ok) {
      setError("Search failed.");
      return;
    }
    const body = (await res.json()) as { patients: StaffPatientHit[] };
    setHits(body.patients ?? []);
    if ((body.patients ?? []).length === 0) setShowRegister(allowRegister);
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setRegLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/patients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          dateOfBirth: dob,
          phoneE164: phone || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        patientId?: string;
      } | null;
      if (!res.ok || !body?.patientId) {
        setError(body?.error ?? "Unable to register patient.");
        return;
      }
      onSelect({
        id: body.patientId,
        name: `${firstName.trim()} ${lastName.trim()}`,
        dateOfBirth: dob,
        phone: phone || null,
      });
      setShowRegister(false);
      setHits([]);
      setQ("");
    } finally {
      setRegLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <FormError message={error} />}
      {selectedId ? (
        <div className="flex items-start justify-between gap-3 rounded-md bg-accent px-3 py-2">
          <p className="text-body-sm text-accent-foreground">
            Selected: <span className="font-semibold">{selectedLabel}</span>
          </p>
          {onClear && (
            <Button type="button" variant="ghost" size="sm" onClick={onClear}>
              Change
            </Button>
          )}
        </div>
      ) : (
        <>
          <form role="search" className="space-y-2" onSubmit={search}>
            <FormLabel htmlFor="staffPatientSearch">Find patient</FormLabel>
            <div className="flex gap-2">
              <Input
                id="staffPatientSearch"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name or phone"
                className="flex-1"
              />
              <Button type="submit" variant="outline">
                <Search aria-hidden />
                Search
              </Button>
            </div>
          </form>
          {hits.length > 0 && (
            <ul className="divide-y divide-border rounded-md border border-border">
              {hits.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    className="min-h-11 w-full px-3 py-2 text-left transition-colors duration-micro hover:bg-muted"
                    onClick={() => {
                      onSelect(h);
                      setHits([]);
                      setShowRegister(false);
                    }}
                  >
                    <span className="font-medium text-foreground">{h.name}</span>
                    <span className="block text-body-sm text-muted-foreground">
                      {h.dateOfBirth}
                      {h.phone ? ` · ${h.phone}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {allowRegister && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setShowRegister((v) => !v)}
            >
              {showRegister ? "Hide new patient form" : "Register new patient"}
            </Button>
          )}
        </>
      )}

      {showRegister && !selectedId && (
        <form onSubmit={register} className="space-y-3 rounded-md border border-border p-3">
          <p className="text-body-sm text-muted-foreground">
            Email and smartphone are optional. Reception can complete care without an online
            account.
          </p>
          <FormField id="regFirst" label="First name" required>
            {(field) => (
              <FormInput
                {...field}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                autoComplete="given-name"
              />
            )}
          </FormField>
          <FormField id="regLast" label="Last name" required>
            {(field) => (
              <FormInput
                {...field}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoComplete="family-name"
              />
            )}
          </FormField>
          <FormField id="regDob" label="Date of birth" required>
            {(field) => (
              <FormInput
                {...field}
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                autoComplete="bday"
              />
            )}
          </FormField>
          <FormField id="regPhone" label="Mobile phone (optional)">
            {(field) => (
              <FormInput
                {...field}
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
            )}
          </FormField>
          <Button type="submit" disabled={regLoading} className="w-full">
            {regLoading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Create patient
          </Button>
        </form>
      )}
    </div>
  );
}
