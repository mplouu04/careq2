import { createServiceClient } from "@/lib/supabase/service";
import { logWarn } from "@/lib/observability";
import type { Json } from "@/types/database";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Append to CF-03 audit_events. actorStaffId is staff_profiles.id when known.
 * Legacy callers may pass Auth user id as userId — we resolve to staff when possible.
 */
export async function logAudit(params: {
  userId?: string | null;
  actorStaffId?: string | null;
  action: string;
  tableName: string;
  recordId?: string | number | null;
  oldValues?: unknown;
  newValues?: unknown;
  ipAddress?: string | null;
}) {
  try {
    const supabase = createServiceClient();
    let actorStaffId = params.actorStaffId ?? null;
    if (!actorStaffId && params.userId) {
      const { data } = await supabase
        .from("staff_profiles")
        .select("id")
        .or(`id.eq.${params.userId},auth_user_id.eq.${params.userId}`)
        .maybeSingle();
      actorStaffId = data?.id ?? null;
    }

    const entityId =
      typeof params.recordId === "string" && UUID_RE.test(params.recordId)
        ? params.recordId
        : null;

    const { error } = await supabase.from("audit_events").insert({
      actor_staff_id: actorStaffId,
      action: params.action,
      entity_table: params.tableName,
      entity_id: entityId,
      before_data: (params.oldValues ?? null) as Json,
      after_data: (params.newValues ?? null) as Json,
      ip_address: params.ipAddress ?? null,
    });
    if (error) {
      logWarn("audit_events_insert_failed", {
        action: params.action,
        error: error.message,
      });
    }
  } catch (err) {
    logWarn("audit_events_insert_failed", {
      action: params.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
