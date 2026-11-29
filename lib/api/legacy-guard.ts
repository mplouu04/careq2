import { NextResponse } from "next/server";
import { unavailableLegacyResponse } from "@/lib/api/unavailable";

type RouteHandler = (
  request: Request,
  context?: { params?: Record<string, string> }
) => Promise<Response>;

/** Wrap a legacy mutating route so it returns 410 instead of hitting archived tables. */
export function withLegacyUnavailable(feature: string, _handler?: RouteHandler): RouteHandler {
  return async () => unavailableLegacyResponse(feature);
}

export function methodNotAllowed() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
