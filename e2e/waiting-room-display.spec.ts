import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { PublicDisplayTicket } from "../lib/visits/public-display";
import { displayFixtureDb, localDisplayFixtures, pairFixture } from "./display-fixtures";

const SCREENSHOTS = process.env.CAREQ_DISPLAY_SHOTS;
const TV_VIEWPORTS = [[1280, 720], [1920, 1080], [3840, 2160]] as const;

async function captureState(page: import("@playwright/test").Page, state: string) {
  if (!SCREENSHOTS) return;
  fs.mkdirSync(SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOTS, state, "1280x720.png") });
}

function ticket(sequenceNo: number, status = "called", destination: string | null = null): PublicDisplayTicket {
  return {
    sequenceNo,
    status,
    destination,
    ticketCode: `Q-${String(sequenceNo).padStart(3, "0")}`,
    calledAt: new Date(Date.UTC(2026, 11, 1, 2, sequenceNo)).toISOString(),
  };
}

function board(called: PublicDisplayTicket[] = [], waiting: PublicDisplayTicket[] = []) {
  return { called, waiting, recent: called.slice(0, 5), updatedAt: new Date().toISOString() };
}

const normalBoard = board(
  [ticket(47, "called", "Consultation Room 2"), ticket(42, "called", "Consultation Room 1"),
    ticket(39, "called", "Assessment Room"), ticket(35, "called", "Consultation Room 3"),
    ticket(31, "called", "Assessment Room"), ticket(27, "called", "Consultation Room 1")],
  [46, 48, 49, 51, 52, 54, 56, 57].map((number) => ticket(number, "waiting", "Unused destination"))
);

test.describe("Waiting-room display", () => {
  test.skip(!localDisplayFixtures, "Requires isolated local display fixtures");
  test.beforeEach(async ({ page, baseURL }) => {
    await pairFixture(page, baseURL!);
  });
  test("TV board loads now-serving layout without staff controls", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/queue");
    await expect(page.getByRole("heading", { name: /now serving/i })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/CAREQ/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /call next/i })).toHaveCount(0);
  });

  test("invalid screen IDs cannot grant queue access", async ({ page }) => {
    await page.context().clearCookies();
    await page.goto("/queue/lobby");
    await expect(page.getByRole("heading", { name: /pair this waiting-room screen/i })).toBeVisible();
    expect((await page.request.get("/api/queue/public")).status()).toBe(403);
  });

  test("administrator can pair a screen once and revocation blocks subsequent polls", async ({ page, browser, baseURL }) => {
    test.setTimeout(90_000);
    await page.context().clearCookies();
    const admin = await browser.newContext({ baseURL });
    try {
      let status = 0;
      for (let attempt = 0; attempt < 6; attempt++) {
        const login = await admin.request.post("/api/auth/login", {
          data: { email: "fictional.admin@careq.local", password: process.env.STAFF_LOCAL_PASSWORD },
        });
        status = login.status();
        if (status !== 429) break;
        if (attempt < 5) await delay(12_000);
      }
      expect(status).toBe(200);
      expect((await admin.request.get("/api/queue/public")).status()).toBe(200);
      const setup = await admin.newPage();
      await setup.goto("/queue?setup=1");
      await setup.getByRole("button", { name: "Generate pairing code" }).click();
      const output = setup.locator("main [role=status]");
      await expect(output).toHaveText(/^[A-Za-z0-9_-]{43}$/);
      const code = await output.innerText();
      await page.goto("/queue");
      await page.getByLabel("Pairing code").fill(code);
      await page.getByRole("button", { name: "Pair screen" }).click();
      await expect(page.getByRole("heading", { name: "Now serving" })).toBeVisible();
      const id = new URL(page.url()).pathname.split("/").at(-1)!;
      const pollStatus = () => page.evaluate(async () => (await fetch("/api/queue/public")).status);
      expect(await pollStatus()).toBe(200);
      const secondContext = await browser.newContext({ baseURL });
      try {
        const second = await secondContext.newPage();
        await second.setViewportSize({ width: 1280, height: 720 });
        await second.goto("/queue");
        await second.getByLabel("Pairing code").fill(code);
        await second.getByRole("button", { name: "Pair screen" }).click();
        await expect(second.locator("main [role=alert]")).toHaveText("The pairing code is invalid or expired.");
        await captureState(second, "expired-pairing");
      } finally {
        await secondContext.close();
      }

      await setup.reload();
      await setup.locator("li").filter({ hasText: id.slice(0, 8) }).getByRole("button", { name: "Revoke" }).click();
      await expect(setup.locator("li").filter({ hasText: id.slice(0, 8) })).toHaveCount(0);
      expect(await pollStatus()).toBe(403);

      const fixture = await pairFixture(page, baseURL!);
      const { error } = await displayFixtureDb().from("display_screen_sessions")
        .update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", fixture);
      expect(error).toBeNull();
      expect(await pollStatus()).toBe(403);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    } finally {
      await admin.close();
    }
  });

  test("empty and normal boards fit the landscape sizes and a narrow browser", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    let payload = board();
    await page.route("**/api/queue/public", (route) => route.fulfill({ json: payload }));
    await page.goto("/queue");
    await expect(page.getByText("No active calls.")).toBeVisible();
    await expect(page.getByText("No waiting tickets.")).toBeVisible();
    await captureState(page, "empty");
    payload = normalBoard;
    await page.reload();
    const latest = page.getByRole("region", { name: "Latest call" });
    await expect(latest).toContainText("Q-047");
    await expect(latest).toContainText("Consultation Room 2");
    await expect(page.getByText("Unused destination")).toHaveCount(0);
    for (const [width, height] of TV_VIEWPORTS) {
      await page.setViewportSize({ width, height });
      const bounds = await page.evaluate(() => ({
        height: document.documentElement.scrollHeight,
        width: document.documentElement.scrollWidth,
      }));
      expect(bounds.height).toBeLessThanOrEqual(height);
      expect(bounds.width).toBeLessThanOrEqual(width);
      if (SCREENSHOTS) {
        fs.mkdirSync(SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SCREENSHOTS, `display-${width}x${height}.png`) });
      }
    }
    await page.setViewportSize({ width: 320, height: 700 });
    await expect(page.getByText("Keep your ticket and listen for your number.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
    const violations = await page.evaluate(async () => {
      const axe = (window as Window & {
        axe?: { run: (options: object) => Promise<{ violations: { id: string }[] }> };
      }).axe;
      if (!axe) throw new Error("axe failed to load");
      return (await axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } }))
        .violations.map(({ id }) => id);
    });
    expect(violations).toEqual([]);

    const longRoomName = "W".repeat(120);
    payload = board(normalBoard.called.map((entry) => ({ ...entry, destination: longRoomName })), normalBoard.waiting);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.reload();
    await expect(latest).toContainText(longRoomName);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(720);
  });

  test("large active set rotates completely with the latest ticket pinned", async ({ page }) => {
    await page.clock.install();
    const calls = Array.from({ length: 22 }, (_, index) => ticket(index + 1));
    const removed = [ticket(91, "completed"), ticket(92, "with_nurse"), ticket(93, "with_doctor"), ticket(94, "no_show")];
    const refreshed = { ...ticket(2), calledAt: "2026-12-01T03:01:00Z" };
    let active = calls;
    await page.route("**/api/queue/public", (route) => route.fulfill({ json: board([...active, ...removed]) }));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/queue");
    const latest = page.getByRole("region", { name: "Latest call" });
    const other = page.getByRole("region", { name: "Other active calls" });
    await expect(latest).toContainText("Q-022");
    await expect(latest).toContainText("Ask reception for directions");
    const seen = new Set<string>();
    for (let index = 1; index <= 6; index++) {
      await expect(other).toContainText(`page ${index} of 6`);
      for (const row of await other.getByRole("listitem").allTextContents()) seen.add(row.slice(0, 5));
      await expect(latest).toContainText("Q-022");
      if (index < 6) await page.clock.runFor(8_000);
    }
    expect(Array.from(seen).sort()).toEqual(calls.slice(0, -1).map(({ ticketCode }) => ticketCode));
    await other.getByRole("button", { name: "Pause rotation" }).click();
    await page.clock.runFor(8_000);
    await expect(other).toContainText("page 6 of 6");
    active = calls.filter((entry) => entry.sequenceNo !== 22 && entry.sequenceNo !== 2).concat(refreshed);
    await page.clock.runFor(4_000);
    await expect(latest).toContainText("Q-002");
    await expect(page.getByText("Q-022", { exact: true })).toHaveCount(0);
    await expect(page.getByText(/^Q-09[1-4]$/)).toHaveCount(0);
  });

  test("connection failure hides old directions and recovers on retry", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.clock.install();
    let disconnected = false;
    await page.route("**/api/queue/public", (route) =>
      disconnected ? route.fulfill({ status: 503 }) : route.fulfill({ json: normalBoard })
    );
    await page.goto("/queue");
    await expect(page.getByRole("status")).toHaveText("Live updates");
    await expect(page.getByText("Q-047")).toBeVisible();
    disconnected = true;
    await page.clock.runFor(4_000);
    await expect(page.getByText("Updates delayed")).toBeVisible();
    await expect(page.getByText("Q-047")).toHaveCount(0);
    await page.clock.runFor(80_000);
    await expect(page.getByText("Disconnected")).toBeVisible();
    await captureState(page, "disconnected");
    disconnected = false;
    await page.clock.runFor(30_000);
    await expect(page.getByRole("status")).toHaveText("Live updates");
    await expect(page.getByText("Q-047")).toBeVisible();
  });

  test("a stalled poll times out and can recover", async ({ page }) => {
    await page.clock.install();
    let requests = 0;
    let stallNext = false;
    let release = () => {};
    const stalled = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/queue/public", async (route) => {
      requests++;
      if (stallNext) {
        stallNext = false;
        await stalled;
        await route.abort().catch(() => undefined);
      } else {
        await route.fulfill({ json: normalBoard });
      }
    });
    try {
      await page.goto("/queue");
      await expect(page.getByRole("status")).toHaveText("Live updates", { timeout: 20_000 });
      const initialRequests = requests;
      stallNext = true;
      await page.clock.runFor(4_000);
      await expect.poll(() => requests).toBe(initialRequests + 1);
      await page.clock.runFor(10_000);
      await expect(page.getByRole("status")).toHaveText("Updates delayed");
      expect(requests).toBe(initialRequests + 1);
      release();
      await page.clock.runFor(8_000);
      await expect(page.getByRole("status")).toHaveText("Live updates");
    } finally {
      release();
    }
  });
});
