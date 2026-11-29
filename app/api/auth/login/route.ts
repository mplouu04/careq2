import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const LoginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(200),
});

/**
 * Staff login via POST body only — credentials never appear in URLs.
 * Validates Auth + active staff_profiles.auth_user_id before accepting the session.
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const allowed = await checkRateLimit("staff_login", ip, 10, 60, true);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (authError || !authData.user) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const service = createServiceClient();
  const { data: staff } = await service
    .from("staff_profiles")
    .select("id, role, is_active, first_name, last_name, email")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();

  if (!staff || staff.is_active !== true) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: "Your account has been deactivated. Contact your clinic administrator." },
      { status: 403 }
    );
  }

  return NextResponse.json({
    ok: true,
    staff: {
      id: staff.id,
      role: staff.role,
      first_name: staff.first_name,
      last_name: staff.last_name,
      email: staff.email,
    },
  });
}
