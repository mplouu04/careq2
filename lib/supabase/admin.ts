import { createClient } from "@supabase/supabase-js";
import { getEnvSafe } from "@/lib/env";

/**
 * Legacy privileged client (untyped against CF-03).
 * Prefer createServiceClient from @/lib/supabase/service for new CF-03 code.
 * Service-role bypasses RLS — never import from client bundles.
 */
export function createAdminClient() {
  const env = getEnvSafe();
  const url = env?.NEXT_PUBLIC_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env?.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing Supabase admin credentials");
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
        }),
    },
  });
}
