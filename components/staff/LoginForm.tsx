"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LogIn, Eye, EyeOff, Loader2 } from "lucide-react";
import { CareqButton, FormLabel, FormInput, FormError } from "@/components/careq";
import { Button } from "@/components/ui/button";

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
        | { error?: string; ok?: boolean; staff?: { role?: string } }
        | null;

      if (!res.ok) {
        setError(payload?.error ?? "Unable to sign in.");
        return;
      }

      // CF-08: administrators land in /admin, not the reception desk.
      const role = payload?.staff?.role;
      const dest =
        role === "admin" && !redirect.startsWith("/admin") ? "/admin" : redirect;

      router.push(dest);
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
        <FormLabel htmlFor="loginEmail">Email</FormLabel>
        <FormInput
          id="loginEmail"
          name="email"
          type="email"
          required
          autoComplete="username"
          spellCheck={false}
          placeholder="you@clinic.com"
          enterKeyHint="next"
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
            className="h-12 min-h-12 rounded-l-none px-3 shrink-0 active:scale-100"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
      </div>

      <CareqButton type="submit" disabled={loading} className="w-full">
        {loading ? (
          <>
            <Loader2 className="animate-spin" aria-hidden />
            Signing in…
          </>
        ) : (
          <>
            <LogIn aria-hidden />
            Login
          </>
        )}
      </CareqButton>

      <p className="text-center text-body-sm text-muted-foreground">
        New staff account?{" "}
        <span className="font-medium text-foreground">Contact your clinic administrator.</span>
      </p>
    </form>
  );
}
