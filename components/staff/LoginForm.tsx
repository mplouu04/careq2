"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LogIn, Eye, EyeOff, Loader2 } from "lucide-react";
import { CareqButton, FormLabel, FormInput, FormError } from "@/components/careq";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Staff login — credentials submitted via POST body only (never query string).
 * Active staff verification happens server-side against staff_profiles.
 */
export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectRaw = searchParams.get("redirect") ?? "/dashboard";
  const ALLOWED_PREFIXES = ["/dashboard", "/admin"];
  const redirect = ALLOWED_PREFIXES.some((p) => redirectRaw.startsWith(p))
    ? redirectRaw
    : "/dashboard";
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData(e.currentTarget);
      const email = String(fd.get("email") ?? "");
      const password = String(fd.get("password") ?? "");

      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const payload = (await res.json().catch(() => null)) as
        | { error?: string; ok?: boolean }
        | null;

      if (!res.ok) {
        setError(payload?.error ?? "Unable to sign in.");
        return;
      }

      router.push(redirect);
      router.refresh();
    } catch {
      setError("Unable to connect. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form method="post" action="/api/auth/login" onSubmit={login} className="space-y-4" autoComplete="on">
      {error && <FormError message={error} />}

      <div>
        <FormLabel htmlFor="loginEmail">Email Address</FormLabel>
        <FormInput
          id="loginEmail"
          name="email"
          type="email"
          required
          autoComplete="username"
          spellCheck={false}
          placeholder="you@clinic.com"
          enterKeyHint="next"
          aria-describedby={error ? "login-error" : undefined}
        />
      </div>

      <div>
        <FormLabel htmlFor="loginPassword">Password</FormLabel>
        <div className="flex">
          <FormInput
            id="loginPassword"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            className="rounded-r-none border-r-0"
            enterKeyHint="done"
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowPassword((v) => !v)}
            className={cn("h-11 rounded-l-none px-3 shrink-0")}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <CareqButton type="submit" disabled={loading} className="w-full min-h-[44px]">
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Signing in...
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" />
            Login
          </>
        )}
      </CareqButton>

      <p className="text-center text-body-sm text-on-surface-variant">
        New staff account?{" "}
        <span className="font-medium text-foreground">Contact your clinic administrator.</span>
      </p>
    </form>
  );
}
