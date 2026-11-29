import { NextResponse } from "next/server";

/** CF-04A: legacy operations against archived tables are not available on the CF-03 schema. */
export function unavailableLegacyResponse(feature: string) {
  return NextResponse.json(
    {
      error: "unavailable",
      code: "LEGACY_ENDPOINT_DISABLED",
      message: `${feature} is not available on the clean foundation schema. Use CF-04 authorized APIs.`,
    },
    { status: 410 }
  );
}

export function legacyMutationDisabled(
  feature: string
): (..._args: unknown[]) => Promise<NextResponse> {
  return async () => unavailableLegacyResponse(feature);
}
