"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { DISPLAY_COOKIE, DISPLAY_TOKEN, hashDisplayToken } from "@/lib/visits/display-access";

const newToken = () => randomBytes(32).toString("base64url");

export async function createDisplayCode() {
  const auth = await requireAdmin();
  if ("error" in auth) return { error: auth.error };
  const code = newToken();
  const { error } = await createServiceClient().from("display_screen_sessions").insert({
    token_hash: hashDisplayToken(code),
    created_by_staff_id: auth.session.staff.id,
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (error) return { error: "Unable to issue a pairing code." };
  revalidatePath("/queue");
  return { code };
}

export async function redeemDisplayCode(form: FormData) {
  const code = form.get("code");
  if (typeof code !== "string" || !DISPLAY_TOKEN.test(code.trim())) redirect("/queue?pairing=invalid");
  const token = newToken();
  const now = new Date();
  const { data, error } = await createServiceClient().from("display_screen_sessions").update({
    token_hash: hashDisplayToken(token),
    paired_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 30 * 86400_000).toISOString(),
  }).eq("token_hash", hashDisplayToken(code.trim())).is("paired_at", null)
    .is("revoked_at", null).gt("expires_at", now.toISOString()).select("id").maybeSingle();
  if (error || !data) redirect("/queue?pairing=invalid");
  (await cookies()).set(DISPLAY_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/",
    maxAge: 30 * 86400,
  });
  redirect(`/queue/${data.id}`);
}

export async function revokeDisplay(form: FormData) {
  const auth = await requireAdmin();
  if ("error" in auth) redirect("/login");
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/queue?setup=1&error=revoke");
  const { error } = await createServiceClient().from("display_screen_sessions")
    .update({ revoked_at: new Date().toISOString() }).eq("id", id.data).is("revoked_at", null);
  if (error) redirect("/queue?setup=1&error=revoke");
  revalidatePath("/queue");
  redirect("/queue?setup=1");
}
