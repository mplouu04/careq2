import { getEnvSafe } from "@/lib/env";

function allowedOrigins(): string[] {
  const appUrl = getEnvSafe()?.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  const origins: string[] = [];
  if (appUrl) {
    try {
      origins.push(new URL(appUrl).origin);
    } catch {
      /* ignore */
    }
  }
  // Local careq_clean app defaults
  origins.push("http://127.0.0.1:3000", "http://localhost:3000");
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
