"use client";

import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { CareqButton, FormField, FormError, FormInput } from "@/components/careq";
import { Button, buttonVariants } from "@/components/ui/button";
import { safePatientReturnTo } from "@/lib/patient/return-to";

type Step = "email" | "code" | "register" | "recovery" | "done";

const patientHeaders = {
  "Content-Type": "application/json",
  "x-careq-patient": "1",
};

/**
 * Email OTP verify + registration. Preserves a validated return destination after success.
 */
export function PatientVerifyFlow() {
  const search = useSearchParams();
  const returnTo = useMemo(
    () => safePatientReturnTo(search.get("next")),
    [search]
  );

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [phone, setPhone] = useState("");
  const [patientNumber, setPatientNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const session = await fetch("/api/patient/session", {
        headers: { "x-careq-patient": "1" },
      });
      if (session.ok) {
        setStep("done");
        setInfo("You are already verified on this device.");
      }
    })();
  }, []);

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault();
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
      setCode("");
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
      const opened = (await openRes.json().catch(() => null)) as { ok?: boolean; next?: string; error?: string } | null;
      if (openRes.ok && opened?.ok) {
        setStep("done");
        setInfo("You are signed in.");
        return;
      }
      if (opened?.next !== "details") {
        setError(opened?.error ?? "Unable to continue. Try again.");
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
          patientNumber: patientNumber.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; next?: string; error?: string } | null;
      if (res.ok && body?.next === "help") {
        setStep("recovery");
        setInfo(null);
        return;
      }
      if (!res.ok || !body?.ok) {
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
      setInfo("Signed out. Verify again when you need private records.");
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
          <p className="text-body-sm text-muted-foreground">
            No smartphone or email? Reception can book and check you in at the front desk.
          </p>
        </form>
      )}

      {step === "code" && (
        <form id="otp-form" onSubmit={confirmCode} className="space-y-4" method="post">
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
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="min-h-11 w-full text-body-sm text-primary underline underline-offset-4"
              disabled={loading}
              onClick={() => requestCode()}
            >
              Resend code
            </button>
            <button
              type="button"
              className="min-h-11 w-full text-body-sm text-muted-foreground underline underline-offset-4"
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
              }}
            >
              Use a different email
            </button>
          </div>
          <p className="text-body-sm text-muted-foreground">
            Code expired? Resend, or ask reception for help if you cannot access email.
          </p>
        </form>
      )}

      {step === "register" && (
        <form onSubmit={register} className="space-y-4" method="post">
          <FormField id="firstName" label="First name" required>
            {(field) => (
              <FormInput
                {...field}
                name="given-name"
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            )}
          </FormField>
          <FormField id="lastName" label="Last name" required>
            {(field) => (
              <FormInput
                {...field}
                name="family-name"
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            id="dob"
            label="Date of birth"
            required
            hint="Used for your clinic profile only, not as a login."
          >
            {(field) => (
              <FormInput
                {...field}
                name="bday"
                type="date"
                autoComplete="bday"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            )}
          </FormField>
          <FormField id="phone" label="Mobile phone (optional)">
            {(field) => (
              <FormInput
                {...field}
                name="tel"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+63…"
              />
            )}
          </FormField>
          <FormField id="patientNumber" label="Patient number (optional)" hint="Enter it if reception has already given you one.">
            {(field) => (
              <FormInput {...field} value={patientNumber} pattern="[Pp]-[0-9]+" maxLength={22}
                onChange={(e) => setPatientNumber(e.target.value)} />
            )}
          </FormField>
          <CareqButton type="submit" disabled={loading} className="w-full">
            {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Create profile
          </CareqButton>
        </form>
      )}

      {step === "recovery" && (
        <section aria-labelledby="identity-help" className="space-y-3">
          <h2 id="identity-help" className="text-title-md" tabIndex={-1} ref={(node) => node?.focus()}>
            Get help with your clinic profile
          </h2>
          <p className="text-body-sm text-muted-foreground">
            Try the email you used before. Reception can help if you have a new email or cannot access your old one.
          </p>
          <Button type="button" variant="outline" onClick={() => {
            setEmail("");
            setCode("");
            setStep("email");
          }}>
            Use previous email
          </Button>
          <p><Link href="/#help-heading" className="text-primary underline">Get help from reception</Link></p>
        </section>
      )}

      {step === "done" && (
        <div className="space-y-4">
          <a href={returnTo} className={buttonVariants({ size: "lg", className: "w-full" })}>
            Continue
          </a>
          <div className="grid gap-2">
            <a
              href="/patient/book"
              className={buttonVariants({ size: "lg", variant: "outline", className: "w-full" })}
            >
              Book a visit
            </a>
            <a
              href="/patient/track"
              className={buttonVariants({ size: "lg", variant: "outline", className: "w-full" })}
            >
              Track my line
            </a>
          </div>
          <Button type="button" variant="ghost" disabled={loading} className="w-full" onClick={logout}>
            Sign out
          </Button>
        </div>
      )}
    </div>
  );
}
