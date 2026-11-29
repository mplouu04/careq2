import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const dynamic = "force-dynamic";

/** Legacy check-in against archived tables — unavailable until CF-04C arrival workflow. */
export const GET = withLegacyUnavailable("Legacy check-in");
export const POST = withLegacyUnavailable("Legacy check-in");
