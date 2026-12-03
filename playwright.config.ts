import { defineConfig, devices } from "@playwright/test";
import { disposableDatabaseTarget } from "./tests/disposable-database";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const appURL = new URL(baseURL);
if (appURL.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(appURL.hostname)) {
  throw new Error("CareQ browser tests require an isolated local application.");
}
const appPort = appURL.port || "80";
const readOnlySmoke = process.env.CAREQ_READ_ONLY_SMOKE === "1";
if (readOnlySmoke && process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:1") {
  throw new Error("The database-free smoke run requires the disabled API endpoint.");
}
if (!readOnlySmoke) disposableDatabaseTarget();

export default defineConfig({
  globalSetup: readOnlySmoke ? undefined : require.resolve("./tests/playwright-database.setup"),
  testDir: "./e2e",
  testMatch: readOnlySmoke ? "smoke.spec.ts" : undefined,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: process.env.CI
      ? `npm run start -- --hostname 127.0.0.1 --port ${appPort}`
      : `npm run dev -- --port ${appPort}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
