import { unavailableLegacyResponse } from "@/lib/api/unavailable";
import { GET as getStaffQueue } from "./staff/route";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  if (new URL(request.url).searchParams.has("ref")) {
    return unavailableLegacyResponse("Legacy public ticket lookup");
  }
  return getStaffQueue();
}

export function POST() {
  return unavailableLegacyResponse("Legacy queue board mutation");
}
