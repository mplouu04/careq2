import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import type { Page } from "@playwright/test";
import type { Database } from "../types/database";

for (const file of [".env.local", ".env.local.staff"]) {
  if (existsSync(file)) loadEnvFile(file);
}

export const localDisplayFixtures = /^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/
  .test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "") && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

export function displayFixtureDb() {
  if (!localDisplayFixtures) throw new Error("Display fixtures require the isolated local stack");
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function pairFixture(page: Page, baseURL: string) {
  const db = displayFixtureDb();
  const { data: staff, error: staffError } = await db.from("staff_profiles").select("id")
    .eq("email", "fictional.admin@careq.local").single();
  if (staffError) throw staffError;
  const token = randomBytes(32).toString("base64url");
  const { data, error } = await db.from("display_screen_sessions").insert({
    token_hash: createHash("sha256").update(token).digest("hex"),
    created_by_staff_id: staff.id,
    paired_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 600_000).toISOString(),
  }).select("id").single();
  if (error) throw error;
  await page.context().addCookies([{ name: "careq_display", value: token, url: baseURL, httpOnly: true }]);
  return data.id;
}
