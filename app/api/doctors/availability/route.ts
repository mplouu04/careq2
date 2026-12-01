import { withLegacyUnavailable } from "@/lib/api/legacy-guard";

export const GET = withLegacyUnavailable("Legacy doctor availability");
