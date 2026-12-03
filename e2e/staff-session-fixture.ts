import { expect, type Page } from "@playwright/test";

export async function loginFixtureStaff(page: Page, role: "admin" | "reception" | "nurse") {
  const password = process.env.STAFF_LOCAL_PASSWORD;
  if (!password) throw new Error("The disposable staff fixture password is required.");
  const data = { email: `fictional.${role}@careq.local`, password };
  let response = await page.request.post("/api/auth/login", { data });
  for (let retry = 0; response.status() === 429 && retry < 5; retry++) {
    await page.waitForTimeout(12_000);
    response = await page.request.post("/api/auth/login", { data });
  }
  expect(response.status()).toBe(200);
}
