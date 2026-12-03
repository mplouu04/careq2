/**
 * Public Supabase env for browser + cookie clients.
 * Throws if missing so misconfigured local/prod fails closed.
 */
export function getPublicSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }
  return { url, anonKey };
}

/** True when the configured API host is the isolated careq_clean local stack. */
export function isLocalCareqCleanSupabase(url = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
      parsed.port === "54321"
    );
  } catch {
    return false;
  }
}

/** Allow the isolated regression app to use its explicitly configured loopback origin. */
export function isLocalDisposableSupabase(url = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  if (process.env.VERCEL_ENV === "production" || !/^[a-f0-9]{64}$/.test(process.env.CAREQ_TEST_DATABASE_TOKEN ?? "")) {
    return false;
  }
  try {
    const parsed = new URL(url ?? "");
    return parsed.protocol === "http:" && parsed.hostname === "127.0.0.1" &&
      !!parsed.port && parsed.port !== "54321" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}
