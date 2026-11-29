import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");

const DISABLED = [
  "app/api/queue/[id]/call/route.ts",
  "app/api/queue/[id]/done/route.ts",
  "app/api/queue/actions/route.ts",
  "app/api/checkin/route.ts",
  "app/api/appointments/route.ts",
  "app/api/patient-verify/route.ts",
];

describe("CF-04A legacy mutation containment", () => {
  it("legacy mutation routes return unavailable helper", () => {
    for (const rel of DISABLED) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(src, rel).toMatch(/withLegacyUnavailable|unavailableLegacyResponse/);
      expect(src, rel).not.toMatch(/from\("checkins"\)|from\("queue"\)/);
    }
  });

  it("authorized transition route remains available", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "app/api/queue/transition/route.ts"),
      "utf8"
    );
    expect(src).toMatch(/transitionQueueTicketAuthorized/);
    expect(src).not.toMatch(/withLegacyUnavailable/);
  });
});
