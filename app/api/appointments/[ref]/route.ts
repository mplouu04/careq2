import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const dynamic = "force-dynamic";

/** Legacy reference+phone cancel — superseded by CF-04C session cancel. */
export const DELETE = withLegacyUnavailable("Legacy appointment cancel-by-reference");
export const GET = withLegacyUnavailable("Legacy appointment cancel-by-reference");
export const POST = withLegacyUnavailable("Legacy appointment cancel-by-reference");
export const PUT = withLegacyUnavailable("Legacy appointment cancel-by-reference");
export const PATCH = withLegacyUnavailable("Legacy appointment cancel-by-reference");
