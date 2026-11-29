import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { getEnvSafe } from "@/lib/env";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function pepper(): string {
  const env = getEnvSafe();
  const value =
    env?.EMAIL_CODE_PEPPER ||
    env?.CRON_SECRET ||
    env?.SUPABASE_SERVICE_ROLE_KEY ||
    null;
  if (!value) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Missing EMAIL_CODE_PEPPER for patient verification hashing");
    }
    return "careq-local-patient-pepper";
  }
  return value;
}

export function hashChallenge(code: string, email: string): string {
  return createHash("sha256")
    .update(`${pepper()}:patient-verify:${normalizeEmail(email)}:${code}`)
    .digest("hex");
}

export function generateNumericCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(`${pepper()}:token:${token}`).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, "hex");
    const bb = Buffer.from(b, "hex");
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}
