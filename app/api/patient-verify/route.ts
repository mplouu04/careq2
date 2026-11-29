import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const dynamic = "force-dynamic";

/**
 * DOB + phone alone is not authentication (CF-04B).
 * Use /api/patient/verify/* email proof + authorized linkage, or staff-assisted registration.
 */
export const POST = withLegacyUnavailable(
  "DOB/phone patient verify (not authentication)"
);
