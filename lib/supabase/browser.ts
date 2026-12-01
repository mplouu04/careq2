import { createBrowserClient } from "@supabase/ssr";
import { getPublicSupabaseEnv } from "@/lib/supabase/public-env";
import type { Database } from "@/types/database";

/**
 * Browser client — anon key only. Never import service-role helpers here.
 * New code must not query private tables from the browser.
 */
export function createBrowserSupabaseClient() {
  const { url, anonKey } = getPublicSupabaseEnv();
  return createBrowserClient<Database>(url, anonKey);
}
