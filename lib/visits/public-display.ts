import { createServiceClient } from "@/lib/supabase/service";
import type { Tables } from "@/types/database";

/** Explicit allowlist for waiting-room / anonymous display payloads. */
export const PUBLIC_DISPLAY_FIELDS = [
  "ticketCode",
  "status",
  "destination",
  "sequenceNo",
  "calledAt",
] as const;

export type PublicDisplayTicket = {
  ticketCode: string;
  status: string;
  destination: string | null;
  sequenceNo: number;
  calledAt: string | null;
};

export type PublicDisplayPayload = {
  clinicDay: string;
  called: PublicDisplayTicket[];
  waiting: PublicDisplayTicket[];
  recent: PublicDisplayTicket[];
  updatedAt: string;
};

const ACTIVE = ["waiting", "called", "with_nurse", "ready_for_doctor", "with_doctor"] as const;

function mapRow(row: Tables<"public_queue_display">): PublicDisplayTicket {
  if (row.ticket_code === null || row.status === null || row.sequence_no === null) {
    throw new Error("Invalid display ticket");
  }
  return {
    ticketCode: row.ticket_code,
    status: row.status,
    destination: row.destination,
    sequenceNo: row.sequence_no,
    calledAt: row.called_at,
  };
}

/** Sanitized board from public_queue_display only — never raw queue_tickets for anon. */
export async function getPublicDisplayPayload(): Promise<PublicDisplayPayload> {
  const service = createServiceClient();
  const clinicDay = new Date().toLocaleString("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).slice(0, 10);

  const rows: PublicDisplayTicket[] = [];
  let after = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await service
      .from("public_queue_display")
      .select("ticket_code, status, destination, sequence_no, called_at")
      .gt("sequence_no", after)
      .order("sequence_no", { ascending: true })
      .limit(pageSize);
    if (error) throw error;

    rows.push(...data.map(mapRow));
    if (data.length < pageSize) break;
    const last = data[data.length - 1].sequence_no;
    if (last === null || last <= after) throw new Error("Invalid display sequence");
    after = last;
  }
  const called = rows.filter((r) =>
    r.status === "called" ||
    r.status === "with_nurse" ||
    r.status === "ready_for_doctor" ||
    r.status === "with_doctor"
  );
  const waiting = rows.filter((r) => r.status === "waiting").slice(0, 8);
  const recent = called
    .filter((r) => r.calledAt)
    .sort((a, b) => String(b.calledAt).localeCompare(String(a.calledAt)))
    .slice(0, 5);

  return {
    clinicDay,
    called,
    waiting,
    recent,
    updatedAt: new Date().toISOString(),
  };
}

export function assertPublicPayloadSafe(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const forbidden = [
    "patient",
    "phone",
    "email",
    "date_of_birth",
    "patientId",
    "appointmentId",
    "triage",
    "notes",
    "first_name",
    "last_name",
  ];
  const text = JSON.stringify(payload).toLowerCase();
  return !forbidden.some((k) => text.includes(k.toLowerCase()));
}

export { ACTIVE };
