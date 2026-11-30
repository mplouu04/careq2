import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("CF-05 cn()", () => {
  it("keeps a text colour next to a custom font-size token", () => {
    const out = cn("text-label-md text-primary-foreground");
    expect(out).toContain("text-label-md");
    expect(out).toContain("text-primary-foreground");
  });

  it("still resolves conflicting font-size tokens", () => {
    expect(cn("text-label-md", "text-body-sm")).toBe("text-body-sm");
  });
});
