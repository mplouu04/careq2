import { NextResponse } from "next/server";
import { withRateLimit } from "@/lib/api/with-auth";
import { unavailableLegacyResponse } from "@/lib/api/unavailable";
import {
  assertPublicPayloadSafe,
  getPublicDisplayPayload,
  PUBLIC_DISPLAY_FIELDS,
} from "@/lib/visits/public-display";

export const dynamic = "force-dynamic";

/**
 * Privacy-safe waiting-room / anonymous display.
 * Reads public_queue_display only — never raw queue_tickets for anon clients.
 */
export const GET = withRateLimit(
  "queue_public",
  async () => {
    const payload = await getPublicDisplayPayload();
    if (!assertPublicPayloadSafe(payload)) {
      return NextResponse.json({ error: "Display unavailable" }, { status: 500 });
    }
    return NextResponse.json({
      ...payload,
      fields: PUBLIC_DISPLAY_FIELDS,
    });
  },
  { max: 120, windowSeconds: 60, failClosed: true }
);

/** Legacy auto-complete / mutations retired — use CF-04D staff queue APIs. */
export async function POST() {
  return unavailableLegacyResponse("Legacy public queue mutation");
}
