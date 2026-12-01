import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { randomUUID } from "node:crypto";
import type { listOperatingHours } from "@/lib/admin/clinic-config";

for (const file of [".env.local", ".env.local.staff"]) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
}

const PASSWORD = process.env.STAFF_LOCAL_PASSWORD ?? "";
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):54321/.test(URL);

test.describe("CF-08 admin workspace", () => {
  test.skip(!LOCAL || !PASSWORD, "Requires local stack + staff password");
  test.setTimeout(120_000);

  test("admin creates and edits future capacity in Booking settings", async ({ page }) => {
    page.setDefaultTimeout(15_000);
    const login = await page.request.post("/api/auth/login", {
      data: { email: "fictional.admin@careq.local", password: PASSWORD },
    });
    expect(login.status()).toBe(200);
    const code = `UI-${randomUUID().slice(0, 8).toUpperCase()}`;
    const payload = { code, name: `Fictional service ${code}`, defaultDurationMinutes: 35 };
    const created = await page.request.post("/api/admin/services", { data: payload });
    expect(created.ok()).toBe(true);
    const { id }: { id: string } = await created.json();
    const schedules = await page.request.get("/api/admin/schedules");
    expect(schedules.ok()).toBe(true);
    const { hours }: { hours: Awaited<ReturnType<typeof listOperatingHours>> } = await schedules.json();
    const calendar = new Date(Date.now() + 5 * 86400_000);
    const open = hours.find((day) => !day.is_closed && day.opens_local);
    if (!open) throw new Error("A configured open day is required");
    while (calendar.getUTCDay() !== open.weekday) calendar.setUTCDate(calendar.getUTCDate() + 1);
    const date = calendar.toISOString().slice(0, 10);
    try {
      await page.goto("/admin/booking-settings");
      const inventory = page.getByRole("region", { name: "Appointment capacity" });
      await inventory.getByRole("combobox", { name: "Service", exact: true }).selectOption(id);
      await inventory.getByLabel("Slot starts").fill(`${date}T${open.opens_local.slice(0, 5)}`);
      await inventory.getByLabel("Total appointment capacity").fill("2");
      await inventory.getByRole("button", { name: "Add slot" }).click();
      const entry = inventory.getByRole("listitem").filter({ hasText: payload.name });
      await expect(entry).toBeVisible();
      await entry.getByLabel("Total capacity").fill("3");
      await entry.getByRole("button", { name: "Save capacity" }).click();
      await expect(inventory.getByRole("status")).toHaveText("Changes saved.");
      await expect.poll(async () => {
        const availability = await page.request.get(`/api/appointments/availability?date=${date}&serviceCode=${code}`);
        return (await availability.json()).slots?.[0]?.remaining;
      }).toBe(3);
      await entry.getByRole("button", { name: "Remove slot" }).click();
      const dialog = page.getByRole("dialog", { name: "Confirm removal" });
      await expect(dialog.getByRole("button", { name: "Keep entry" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(entry.getByRole("button", { name: "Remove slot" })).toBeFocused();
      await entry.getByRole("button", { name: "Remove slot" }).click();
      await dialog.getByRole("button", { name: "Confirm removal" }).click();
      await expect(entry).toHaveCount(0);
    } finally {
      const disabled = await page.request.post("/api/admin/services", {
        data: { ...payload, id, isActive: false },
        timeout: 10_000,
      });
      expect(disabled.ok()).toBe(true);
    }
  });

  test("admin shell sidebar routes and modules load from live APIs", async ({ page }) => {
    let status = 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await page.request.post("/api/auth/login", {
        data: { email: "fictional.admin@careq.local", password: PASSWORD },
      });
      status = res.status();
      if (status !== 429) break;
      await page.waitForTimeout(12_000);
    }
    expect(status).toBe(200);

    const schedules = "/api/admin/schedules";
    const original = await page.request.get(schedules);
    expect(original.ok()).toBe(true);
    const { hours }: { hours: Awaited<ReturnType<typeof listOperatingHours>> } = await original.json();
    const [first, second] = hours;
    try {
      const result = await page.request.post(schedules, {
        data: { hours: [
          { ...first, is_closed: !first.is_closed },
          { ...second, opens_local: "99:00", is_closed: false },
        ] },
      });
      expect(result.status()).toBe(400);
      const current = await page.request.get(schedules);
      expect(current.ok()).toBe(true);
      expect((await current.json()).hours).toEqual(hours);
    } finally {
      const current = await page.request.get(schedules);
      if (current.ok() && JSON.stringify((await current.json()).hours) !== JSON.stringify(hours)) {
        const restored = await page.request.post(schedules, { data: { hours: [first] } });
        expect(restored.ok()).toBe(true);
      }
    }

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: /^overview$/i })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("navigation", { name: /administrator/i })).toBeVisible();

    for (const [href, heading] of [
      ["/admin/staff", /staff/i],
      ["/admin/services", /services/i],
      ["/admin/rooms", /rooms/i],
      ["/admin/schedules", /schedules/i],
      ["/admin/booking-settings", /booking settings/i],
      ["/admin/display", /display/i],
      ["/admin/audit", /audit history/i],
      ["/admin/clinic-settings", /clinic settings/i],
    ] as const) {
      await page.goto(href);
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible({
        timeout: 20_000,
      });
    }

    const staffApi = await page.request.get("/api/admin/staff");
    expect(staffApi.status()).toBe(200);
    const servicesApi = await page.request.get("/api/admin/services");
    expect(servicesApi.status()).toBe(200);
  });
});
