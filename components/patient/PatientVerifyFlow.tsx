"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { CareqButton, FormLabel, FormInput, FormError, FormHelperText } from "@/components/careq";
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
      {error && <FormError message={error} />}
      {info && !error && <FormHelperText>{info}</FormHelperText>}

      {step === "email" && (
        <form onSubmit={requestCode} className="space-y-4" method="post">
          <div>
            <FormLabel htmlFor="patientEmail" required>
              Email
            </FormLabel>
            <FormInput
              id="patientEmail"
              name="email"
              type="email"
              required
              autoComplete="email"
              spellCheck={false}
              inputMode="email"
              enterKeyHint="send"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
            <FormHelperText>
              We email a one-time code. This proves you control the address — it does not claim an
              existing clinic record by itself.
            </FormHelperText>
          </div>
          <CareqButton type="submit" disabled={loading} className="w-full min-h-[44px]">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Send code
          </CareqButton>
        </form>
      )}

      {step === "code" && (
        <form onSubmit={confirmCode} className="space-y-4" method="post">
          <div>
            <FormLabel htmlFor="patientCode" required>
              Verification code
            </FormLabel>
            <FormHelperText id="otp-format-hint">
              Enter the 6-digit code from your email. You can paste the whole code into this field.
            </FormHelperText>
            <FormInput
              id="patientCode"
              name="otp"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              autoComplete="one-time-code"
              required
              maxLength={6}
              enterKeyHint="done"
              aria-describedby="otp-format-hint"
              className="font-mono text-lg tracking-[0.35em] min-h-12"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>
          <CareqButton type="submit" disabled={loading || code.length !== 6} className="w-full min-h-[44px]">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Verify code
          </CareqButton>
          <button
            type="button"
            className="w-full min-h-[44px] text-body-sm text-on-surface-variant underline-offset-2 hover:underline"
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
          <CareqButton type="submit" disabled={loading} className="w-full min-h-[44px]">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create profile
          </CareqButton>
        </form>
      )}

      {step === "done" && (
        <div className="space-y-4">
          <p className="text-body-md text-on-surface">
            You can close this page or sign out when you are finished.
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            className="w-full min-h-[44px]"
            onClick={logout}
          >
            Sign out
          </Button>
        </div>
      )}
    </div>
  );
}
