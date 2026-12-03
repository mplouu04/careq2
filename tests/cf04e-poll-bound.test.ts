import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");

describe("useBoundedPoll request bounding (source contract)", () => {
  it("enforces single in-flight fetch, abort on unmount, and visibility pause", () => {
    const src = fs.readFileSync(path.join(ROOT, "lib/hooks/useBoundedPoll.ts"), "utf8");
    expect(src).toMatch(/if \(abortRef\.current\)/);
    expect(src).toMatch(/abortRef\.current = ac/);
    expect(src).toMatch(/if \(abortRef\.current === ac\) abortRef\.current = null/);
    expect(src).toMatch(/abortRef\.current\?\.abort/);
    expect(src).toMatch(/generationRef/);
    expect(src).toMatch(/visibilitychange/);
    expect(src).toMatch(/document\.hidden/);
    expect(src).toMatch(/requestCount/);
  });
});
