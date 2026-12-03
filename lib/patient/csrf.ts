import { getEnvSafe } from "@/lib/env";
import { isLocalCareqCleanSupabase, isLocalDisposableSupabase } from "@/lib/supabase/public-env";

function allowedOrigins(): string[] {
  const env = getEnvSafe();
  const appUrl = env?.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  const databaseUrl = env?.NEXT_PUBLIC_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const local = process.env.VERCEL_ENV !== "production"
    && isLocalCareqCleanSupabase(databaseUrl);
  const disposable = isLocalDisposableSupabase(databaseUrl);
  const origins: string[] = [];
  if (appUrl) {
    try {
      const url = new URL(appUrl);
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if ((url.protocol === "https:" && !loopback)
        || ((local || disposable) && loopback && ["http:", "https:"].includes(url.protocol))) {
        origins.push(url.origin);
      }
    } catch {
      /* ignore */
    }
  }
  if (local && process.env.NODE_ENV !== "production") {
    origins.push("http://127.0.0.1:3000", "http://localhost:3000");
  }
  return Array.from(new Set(origins));
}

function originAllowed(origin: string): boolean {
  return allowedOrigins().includes(origin);
}

/**
 * CSRF gate for cookie-authenticated patient mutations.
 * When Origin is present it is authoritative — a custom header must not bypass a bad Origin.
 */
export function assertPatientMutationOrigin(request: Request): boolean {
  if (!allowedOrigins().length) return false;
  const origin = request.headers.get("origin");
  if (origin) {
    return originAllowed(origin);
  }

  // Some same-origin navigations omit Origin; require both same-site fetch metadata and app header.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site" && fetchSite !== "none") {
    return false;
  }
  return request.headers.get("x-careq-patient") === "1";
}

/** Restrictive CORS for authenticated patient mutation responses. */
export function patientCorsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get("origin");
  if (!origin || !originAllowed(origin)) {
    return {
      "Access-Control-Allow-Origin": "null",
      Vary: "Origin",
    };
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "content-type, x-careq-patient",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    Vary: "Origin",
  };
}
