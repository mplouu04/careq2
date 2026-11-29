import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const dynamic = "force-dynamic";

/** Legacy queue mutation — disabled on CF-03 schema. Use POST /api/queue/transition. */
export const POST = withLegacyUnavailable("Legacy queue mutation");
export const PUT = withLegacyUnavailable("Legacy queue mutation");
export const PATCH = withLegacyUnavailable("Legacy queue mutation");
export const DELETE = withLegacyUnavailable("Legacy queue mutation");