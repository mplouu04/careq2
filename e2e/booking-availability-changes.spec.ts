import { test, expect } from "@playwright/test";

test("booking checks current capacity before submitting a selected slot", async ({ page }) => {
  const service = { id: "fictional-service", code: "GEN", name: "General Consultation" };
  const date = "2030-01-08";
  const slot = { id: "fictional-slot", startsAt: `${date}T01:00:00Z`, remaining: 1 };
  let available = true;
  let bookingWrites = 0;

  await page.route("**/api/patient/session", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/visits/history", (route) => route.fulfill({ json: { visits: [] } }));
  await page.route("**/api/appointments/availability?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: params.has("services") ? { services: [service] }
      : params.has("date") ? { slots: available ? [slot] : [] } : { dates: [{ date }] } });
  });
  await page.route("**/api/appointments", (route) => {
    if (route.request().method() === "POST") bookingWrites++;
    return route.fulfill({ status: 500, json: { error: "Unexpected booking attempt" } });
  });

  await page.goto(`/patient/book?service=${service.id}&date=${date}&slot=${slot.id}`);
  const reserve = page.getByRole("button", { name: "Reserve this time" });
  await expect(page.getByRole("button", { name: /available/i })).toBeVisible();
  await expect(reserve).toBeEnabled();
  available = false;
  await reserve.click();
  await expect(page.getByText("That time is no longer available. Pick another.")).toBeVisible();
  await expect(reserve).toBeDisabled();
  expect(bookingWrites).toBe(0);
});
