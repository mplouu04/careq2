import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

/** Readable patient search for reception (no UUID typing required). */
export async function GET(request: Request) {
  const auth = await requireStaff(["admin", "receptionist", "nurse", "doctor"]);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) {
    return NextResponse.json({ patients: [] });
  }

  const service = createServiceClient();
  const digits = q.replace(/\D/g, "");
  let query = service
    .from("patients")
    .select("id, first_name, last_name, date_of_birth, phone_e164, email")
    .limit(20);

  if (digits.length >= 4) {
    query = query.or(
      `phone_e164.ilike.%${digits}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%`
    );
  } else {
    query = query.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%`);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }

  return NextResponse.json({
    patients: (data ?? []).map((p) => ({
      id: p.id,
      name: `${p.first_name} ${p.last_name}`,
      dateOfBirth: p.date_of_birth,
      phone: p.phone_e164,
      email: p.email,
    })),
  });
}
