/**
 * Browser Supabase client (anon key).
 * Auth session only for staff login — do not query private tables from the browser.
 */
export { createBrowserSupabaseClient as createClient } from "@/lib/supabase/browser";
