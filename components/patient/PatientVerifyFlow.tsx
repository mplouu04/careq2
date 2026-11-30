"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { CareqButton, FormField, FormLabel, FormInput, FormError } from "@/components/careq";
import { Button } from "@/components/ui/button";

type Step = "email" | "code" | "register" | "done";

const patientHeaders = {
  "Content-Type": "application/json",
  "x-careq-patient": "1",
};

/**
 * Minimal patient email verification + registration/session open.
 * One primary action per step; autofill-friendly OTP field.
 */
export function PatientVerifyFlow() {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/patient/verify/request", {
        method: "POST",
        headers: patientHeaders,
        body: JSON.stringify({ email }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to send code.");
        return;
      }
      setInfo("If that email can receive mail, a code is on the way. Check your inbox.");
      setStep("code");
    } catch {
      setError("Unable to connect. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/patient/verify/confirm", {
        method: "POST",
        headers: patientHeaders,
        body: JSON.stringify({ email, code }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Invalid or expired code.");
        document.getElementById("patientCode")?.focus();
        return;
      }

      const openRes = await fetch("/api/patient/register", {
        method: "POST",
        headers: patientHeaders,
        body: JSON.stringify({ action: "open_session" }),
      });
      if (openRes.ok) {
        setStep("done");
        setInfo("You are signed in.");
        return;
      }
      setStep("register");
      setInfo("Email verified. Create your clinic profile to continue.");
    } catch {
      setError("Unable to connect. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/patient/register", {
        method: "POST",
        headers: patientHeaders,
        body: JSON.stringify({
          action: "register",
          firstName,
          lastName,
          dateOfBirth,
          phoneE164: phone || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "Unable to complete registration.");
        return;
      }
      setStep("done");
      setInfo("Your profile is ready.");
    } catch {
      setError("Unable to connect. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setLoading(true);
    try {
      await fetch("/api/patient/session", {
        method: "DELETE",
        headers: { "x-careq-patient": "1" },
      });
      setStep("email");
      setCode("");
      setInfo("Signed out.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && step !== "code" && <FormError message={error} />}
      {info && !error && (
        <p role="status" className="rounded-md bg-accent px-4 py-3 text-body-sm text-accent-foreground">
          {info}
        </p>
      )}

      {step === "email" && (
        <form onSubmit={requestCode} className="space-y-4" method="post">
          <FormField
            id="patientEmail"
            label="Email"
            required
            hint="We email a one-time code. This proves you control the address. It does not claim an existing clinic record by itself."
          >
            {(field) => (
              <FormInput
                {...field}
                name="email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                inputMode="email"
                enterKeyHint="send"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            )}
          </FormField>
          <CareqButton type="submit" disabled={loading} className="w-full">
            {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Send code
          </CareqButton>
        </form>
      )}

      {step === "code" && (
        <form onSubmit={confirmCode} className="space-y-4" method="post">
          <FormField
            id="patientCode"
            label="Verification code"
            required
            hint="Enter the 6-digit code from your email. You can paste the whole code."
            error={error}
          >
            {(field) => (
              <FormInput
                {...field}
                name="otp"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                autoComplete="one-time-code"
                maxLength={6}
                enterKeyHint="done"
                className="font-mono text-headline-sm tracking-[0.35em]"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            )}
          </FormField>
          <CareqButton type="submit" disabled={loading || code.length !== 6} className="w-full">
            {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Verify code
          </CareqButton>
          <button
            type="button"
            className="w-full min-h-11 text-body-sm text-primary underline underline-offset-4"
            onClick={() => {
              setStep("email");
              setCode("");
              setError(null);
            }}
          >
            Use a different email
          </button>
        </form>
      )}

      {step === "register" && (
        <form onSubmit={register} className="space-y-4" method="post">
          <div>
            <FormLabel htmlFor="firstName" required>
              First name
            </FormLabel>
            <FormInput
              id="firstName"
              name="given-name"
              autoComplete="given-name"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
          </div>
          <div>
            <FormLabel htmlFor="lastName" required>
              Last name
            </FormLabel>
            <FormInput
              id="lastName"
              name="family-name"
              autoComplete="family-name"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
          </div>
          <div>
            <FormLabel htmlFor="dob" required>
              Date of birth
            </FormLabel>
            <FormInput
              id="dob"
              name="bday"
              type="date"
              autoComplete="bday"
              required
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
            />
          </div>
          <div>
            <FormLabel htmlFor="phone">Mobile phone (optional)</FormLabel>
            <FormInput
              id="phone"
              name="tel"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+63…"
            />
          </div>
          <CareqButton type="submit" disabled={loading} className="w-full">
            {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Create profile
          </CareqButton>
        </form>
      )}

      {step === "done" && (
        <div className="space-y-4">
          <div className="grid gap-2">
            <Button asChild size="lg">
              <a href="/patient/book">Book or manage a visit</a>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="/patient/track">See my place in line</a>
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            disabled={loading}
            className="w-full"
            onClick={logout}
          >
            Sign out
          </Button>
        </div>
      )}
    </div>
  );
}
