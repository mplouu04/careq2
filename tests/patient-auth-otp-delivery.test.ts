import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmEmailVerification, requestEmailVerification } from "@/lib/patient/verification";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  generateLink: vi.fn(),
}));

vi.mock("@/lib/clinic-public", () => ({ getClinicPublicInfo: vi.fn() }));
vi.mock("@/lib/email/mailpit", () => ({ canUseLocalMailpit: () => false, sendViaMailpit: vi.fn() }));
vi.mock("@/lib/supabase/public-env", () => ({
  getPublicSupabaseEnv: () => ({ url: "https://example.test", anonKey: "test" }),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithOtp: mocks.signInWithOtp, verifyOtp: mocks.verifyOtp } }),
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: mocks.from,
    rpc: mocks.rpc,
    auth: { admin: { signOut: mocks.signOut, generateLink: mocks.generateLink } },
  }),
}));

const email = "patient@example.test";
const noStaff = () => ({
  select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
});

describe("default Supabase Auth OTP delivery", () => {
  beforeEach(() => vi.resetAllMocks());

  it("requests delivery through Auth while keeping a local attempt record", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocks.from
      .mockReturnValueOnce(noStaff())
      .mockReturnValueOnce({ select: () => ({ eq: () => ({ eq: () => ({ gte: async () => ({ count: 0 }) }) }) }) })
      .mockReturnValueOnce({ update: () => ({ eq: () => ({ eq: () => ({ is: async () => ({ error: null }) }) }) }) })
      .mockReturnValueOnce({ insert });
    mocks.signInWithOtp.mockResolvedValue({ error: null });

    await expect(requestEmailVerification(email)).resolves.toEqual({ ok: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ email, attempt_count: 0, max_attempts: 5 }));
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({ email });
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it("discards the Auth session and consumes the local attempt before issuing a patient proof", async () => {
    const attempt = { id: "attempt", attempt_count: 0, max_attempts: 5, challenge_hash: "server-only" };
    const query = {
      select: () => query, eq: () => query, is: () => query, gt: () => query,
      order: () => query, limit: () => query, maybeSingle: async () => ({ data: attempt }),
    };
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocks.from.mockReturnValueOnce(query)
      .mockReturnValueOnce({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) })
      .mockReturnValueOnce({ insert });
    mocks.verifyOtp.mockResolvedValue({ data: { session: { access_token: "temporary" }, user: { id: "auth-user", email } } });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.rpc.mockResolvedValue({ data: true });

    const result = await confirmEmailVerification(email, "123456");
    expect(result).toEqual({ ok: true, proofToken: expect.any(String) });
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ email, token: "123456", type: "email" });
    expect(mocks.signOut).toHaveBeenCalledWith("temporary", "local");
    expect(mocks.rpc).toHaveBeenCalledWith("consume_patient_verification", { p_id: "attempt", p_challenge_hash: "server-only" });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ email, token_hash: expect.any(String) }));
  });
});
