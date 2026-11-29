import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const dynamic = "force-dynamic";

/** Legacy appointment booking/lookup against archived tables — CF-04C. */
export const GET = withLegacyUnavailable("Legacy appointments");
export const POST = withLegacyUnavailable("Legacy appointments");
export const PUT = withLegacyUnavailable("Legacy appointments");
export const PATCH = withLegacyUnavailable("Legacy appointments");
export const DELETE = withLegacyUnavailable("Legacy appointments");
