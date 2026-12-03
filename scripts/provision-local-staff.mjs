#!/usr/bin/env node
/**
 * Local-only fictional staff Auth provisioning for careq_clean.
 * Safe to re-run. Refuses non-local Supabase targets.
 *
 * Usage:
 *   node scripts/provision-local-staff.mjs
 *
 * Credentials: STAFF_LOCAL_PASSWORD env, or generated once into .env.local.staff (gitignored).
 */
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STAFF_ENV_PATH = resolve(ROOT, ".env.local.staff");

const LOCAL_URL = "http://127.0.0.1:54321";

const FIXTURES = [
  {
    id: "00000000-0000-4000-8000-0000000000a1",
    email: "fictional.admin@careq.local",
    role: "admin",
    first_name: "Avery",
    last_name: "Admin",
  },
  {
    id: "00000000-0000-4000-8000-0000000000a2",
    email: "fictional.reception@careq.local",
    role: "receptionist",
    first_name: "Riley",
    last_name: "Reception",
  },
  {
    id: "00000000-0000-4000-8000-0000000000a3",
    email: "fictional.nurse@careq.local",
    role: "nurse",
    first_name: "Noah",
    last_name: "Nurse",
  },
  {
    id: "00000000-0000-4000-8000-0000000000a4",
    email: "fictional.doctor@careq.local",
    role: "doctor",
    first_name: "Drew",
    last_name: "Doctor",
  },
];

function loadDotEnvLocal() {
  const path = resolve(ROOT, ".env.local");
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    out[m[1].trim()] = m[2].trim();
  }
  return out;
}

function assertLocalTarget(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Refusing: invalid Supabase URL ${url}`);
  }
  const ok =
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
    parsed.port === "54321";
  if (!ok) {
    throw new Error(
      `Refusing: provisioning only allowed against local careq_clean (${LOCAL_URL}), got ${url}`
    );
  }
}

function resolvePassword() {
  if (process.env.STAFF_LOCAL_PASSWORD) return process.env.STAFF_LOCAL_PASSWORD;
  if (existsSync(STAFF_ENV_PATH)) {
    const raw = readFileSync(STAFF_ENV_PATH, "utf8");
    const m = raw.match(/^STAFF_LOCAL_PASSWORD=(.+)$/m);
    if (m?.[1]) return m[1].trim();
  }
  const generated = randomBytes(18).toString("base64url");
  writeFileSync(
    STAFF_ENV_PATH,
    `# Local-only fictional staff password (gitignored)\nSTAFF_LOCAL_PASSWORD=${generated}\n`,
    "utf8"
  );
  console.log(`Wrote ${STAFF_ENV_PATH}`);
  return generated;
}

async function findAuthUserByEmail(admin, email) {
  const perPage = 200;
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < perPage) return null;
    page += 1;
  }
}

async function main() {
  const env = { ...loadDotEnvLocal(), ...process.env };
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? LOCAL_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY required (from .env.local / supabase status)");
  }

  assertLocalTarget(url);
  const password = resolvePassword();

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  for (const fixture of FIXTURES) {
    const { data: profile, error: profileError } = await admin
      .from("staff_profiles")
      .select("email, role, auth_user_id")
      .eq("id", fixture.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profile && (profile.email !== fixture.email || profile.role !== fixture.role)) {
      throw new Error(`Local staff fixture ID is already reserved for a different profile (${fixture.role}).`);
    }
    let user = await findAuthUserByEmail(admin, fixture.email);
    if (profile?.auth_user_id && user?.id !== profile.auth_user_id) {
      throw new Error(`Local staff fixture has an unexpected Auth link (${fixture.role}).`);
    }
    if (!user) {
      const { data, error } = await admin.auth.admin.createUser({
        email: fixture.email,
        password,
        email_confirm: true,
        app_metadata: {
          staff_role: fixture.role,
          staff_active: true,
        },
      });
      if (error) throw error;
      user = data.user;
      console.log(`created auth user ${fixture.email}`);
    } else {
      const { error } = await admin.auth.admin.updateUserById(user.id, {
        password,
        email_confirm: true,
        app_metadata: {
          staff_role: fixture.role,
          staff_active: true,
        },
      });
      if (error) throw error;
      console.log(`updated auth user ${fixture.email}`);
    }

    const { error: linkError } = await admin
      .from("staff_profiles")
      .upsert({
        id: fixture.id,
        auth_user_id: user.id,
        is_active: true,
        role: fixture.role,
        first_name: fixture.first_name,
        last_name: fixture.last_name,
        email: fixture.email,
      }, { onConflict: "id" });

    if (linkError) throw linkError;
    console.log(`linked staff_profiles ${fixture.role} -> ${user.id}`);
  }

  console.log("Provisioning complete. Password in STAFF_LOCAL_PASSWORD or .env.local.staff");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
