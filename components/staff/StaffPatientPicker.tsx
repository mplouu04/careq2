"use client";

import { useId, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { FormError, FormField, FormInput, FormLabel } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type StaffPatientHit = {
  id: string;
  name: string;
  dateOfBirth: string;
  phoneLast4: string | null;
  patientNumber?: string;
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
  const searchId = useId();
  const [patientNumber, setPatientNumber] = useState("");
  const [candidate, setCandidate] = useState<StaffPatientHit | null>(null);
  const [review, setReview] = useState(false);
  const [reviewReason, setReviewReason] = useState("");
  const [requestId, setRequestId] = useState("");

  async function findPatients(term: string) {
    const response = await fetch(`/api/staff/patients/search?q=${encodeURIComponent(term)}`);
    if (!response.ok) throw new Error("Search failed.");
    const body = (await response.json()) as { patients: StaffPatientHit[] };
    return body.patients;
  }

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    if (q.trim().length < 2) {
      setError("Enter at least 2 characters.");
      return;
    }
    try {
      setCandidate(null);
      const results = await findPatients(q.trim());
      setHits(results);
      if (!results.length) setShowRegister(allowRegister);
    } catch {
      setError("Search failed.");
    }
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setRegLoading(true);
    setError(null);
    try {
      const key = requestId || crypto.randomUUID();
      setRequestId(key);
      const res = await fetch("/api/staff/patients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          dateOfBirth: dob,
          phoneE164: phone || null,
          patientNumber: patientNumber.trim() || undefined,
          requestId: key,
          reviewReason: review ? reviewReason.trim() : undefined,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        patientId?: string;
        patientNumber?: string;
      } | null;
      if (!res.ok || !body?.patientId) {
        setError(body?.error ?? "Unable to register patient.");
        if (res.status === 409) {
          setReview(true);
          const terms = [patientNumber.trim(), `${firstName.trim()} ${lastName.trim()}`, phone.trim()]
            .filter((term) => term.length >= 2);
          const matches = await Promise.all(terms.map(findPatients));
          setHits(Array.from(new Map(matches.flat().map((hit) => [hit.id, hit])).values()));
        }
        return;
      }
      onSelect({
        id: body.patientId,
        name: `${firstName.trim()} ${lastName.trim()}`,
        dateOfBirth: dob,
        phoneLast4: phone.trim().slice(-4) || null,
        patientNumber: body.patientNumber,
      });
      setShowRegister(false);
      setHits([]);
      setQ("");
      setReview(false);
      setReviewReason("");
      setRequestId("");
    } catch {
      setError("Unable to finish the request. Try again.");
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
            <FormLabel htmlFor={searchId}>Find patient</FormLabel>
            <div className="flex gap-2">
              <Input
                id={searchId}
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Patient number, name or phone"
                className="min-w-0 flex-1"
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
                    onClick={() => setCandidate(h)}
                  >
                    <span className="font-medium text-foreground">{h.name}</span>
                    <span className="block text-body-sm text-muted-foreground">
                      {h.dateOfBirth}
                      {h.patientNumber ? ` / ${h.patientNumber}` : ""}
                      {h.phoneLast4 ? ` / Phone ends in ${h.phoneLast4}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {candidate && (
            <div role="group" aria-label="Verify patient" className="space-y-2 rounded-md border border-border p-3">
              <p className="text-body-sm">
                Confirm {candidate.name}&apos;s identity in person before using this record.
              </p>
              <Button type="button" onClick={() => {
                onSelect(candidate);
                setCandidate(null);
                setHits([]);
                setShowRegister(false);
                setReview(false);
                setReviewReason("");
                setRequestId("");
              }}>Confirm identity and select</Button>
            </div>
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
        <form onSubmit={register} onChange={() => setRequestId("")} className="space-y-3 rounded-md border border-border p-3">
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
          <FormField id="regPatientNumber" label="Patient number (optional)">
            {(field) => (
              <FormInput {...field} value={patientNumber} pattern="[Pp]-[0-9]+" maxLength={22}
                onChange={(e) => setPatientNumber(e.target.value)} />
            )}
          </FormField>
          {review && (
            <FormField id="regReviewReason" label="Why is this a different patient?" required
              hint="Review the possible matches above. Record your reason without sensitive details.">
              {(field) => (
                <FormInput {...field} value={reviewReason} minLength={5} maxLength={250}
                  onChange={(e) => setReviewReason(e.target.value)} />
              )}
            </FormField>
          )}
          <Button type="submit" disabled={regLoading} className="w-full">
            {regLoading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {review ? "Create separate patient record" : "Create patient"}
          </Button>
        </form>
      )}
    </div>
  );
}
