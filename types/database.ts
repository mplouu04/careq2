/**
 * Canonical CF-03 database schema types for new application code.
 * Generated from the local careq_clean schema — regenerate after migrations:
 *   npx supabase gen types typescript --schema public
 */
import type { Database } from "./database.generated";

export type { Database, Json, Tables, TablesInsert, TablesUpdate, Enums } from "./database.generated";

export type StaffRole = Database["public"]["Enums"]["staff_role"];
export type QueueTicketStatus = Database["public"]["Enums"]["queue_ticket_status"];
export type StaffProfileRow = Database["public"]["Tables"]["staff_profiles"]["Row"];
