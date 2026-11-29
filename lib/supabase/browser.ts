import { createBrowserClient } from "@supabase/ssr";
import { getPublicSupabaseEnv } from "@/lib/supabase/public-env";

/**
 * Browser client — anon key only. Never import service-role helpers here.
 * Untyped until legacy browser queries migrate to CF-03 (CF-04B+).
 * New code must not query private tables from the browser.
 */
export function createBrowserSupabaseClient() {
  const { url, anonKey } = getPublicSupabaseEnv();
  return createBrowserClient(url, anonKey);
}
