import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { displayFixtureDb, localDisplayFixtures } from "./display-fixtures";

test("an existing staff session loses access after a role change, deactivation and unlinking", async ({ page }) => {
  test.skip(!localDisplayFixtures, "Requires the isolated local Supabase stack");
  const db = displayFixtureDb();
  const email = `offboarding.${randomUUID()}@careq.local`;
  const password = `Fixture-${randomUUID()}!`;
  const { data: auth, error: authError } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (authError || !auth.user) throw authError ?? new Error("Missing fictional Auth user");
  const { data: staff, error: staffError } = await db.from("staff_profiles").insert({
    auth_user_id: auth.user.id, email, first_name: "Fictional", last_name: "Offboarding",
    role: "receptionist", is_active: true,
  }).select("id").single();
  if (staffError) throw staffError;
  const searchStatus = async () => (await page.request.get("/api/staff/patients/search?q=Fictional")).status();
  expect((await page.request.post("/api/auth/login", { data: { email, password } })).status()).toBe(200);
  expect(await searchStatus()).toBe(200);
  const deniedOrigin = await page.request.post("/api/staff/patients", {
    headers: { Origin: "https://outside.example", "x-careq-patient": "1" },
    data: {},
  });
  expect(deniedOrigin.status()).toBe(403);
  const update = async (values: { role?: "nurse"; is_active?: boolean; auth_user_id?: null }) => {
    const { error } = await db.from("staff_profiles").update(values).eq("id", staff.id);
    expect(error).toBeNull();
  };
  await update({ role: "nurse" });
  expect(await searchStatus()).toBe(403);
  await update({ is_active: false });
  expect(await searchStatus()).toBe(401);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Staff sign-in" })).toBeVisible();
  await update({ is_active: true, auth_user_id: null });
  expect(await searchStatus()).toBe(401);
  const { data } = await db.from("staff_profiles").select("id,auth_user_id").eq("id", staff.id).single();
  expect(data).toEqual({ id: staff.id, auth_user_id: null });
  await update({ is_active: false });
});
