import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyDisposableDatabase } from "./disposable-database";

describe("fixture database isolation", () => {
  const fetchMarker = vi.fn();

  beforeEach(() => {
    fetchMarker.mockReset();
    vi.stubGlobal("fetch", fetchMarker);
    vi.stubEnv("CAREQ_TEST_DATABASE_TOKEN", "a".repeat(64));
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fictional-test-key");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(["http://127.0.0.1:54321", "https://clinic.supabase.co"])(
    "rejects %s before contacting it",
    async (endpoint) => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", endpoint);
      await expect(verifyDisposableDatabase()).rejects.toThrow("verified disposable");
      expect(fetchMarker).not.toHaveBeenCalled();
    },
  );

  it("requires the database to confirm the matching marker on a separate loopback API", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54341");
    fetchMarker.mockResolvedValueOnce(Response.json(false));
    await expect(verifyDisposableDatabase()).rejects.toThrow("fixture marker");
    fetchMarker.mockResolvedValueOnce(Response.json(true));
    await expect(verifyDisposableDatabase()).resolves.toBeUndefined();
  });
});
