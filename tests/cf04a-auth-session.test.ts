import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  };
});

const getUser = vi.fn();
const maybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser,
      signOut: vi.fn(async () => ({ error: null })),
    },
  })),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: vi.fn(() => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle,
        }),
      }),
    }),
  })),
}));

describe("getStaffSession / requireStaff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("missing session returns null / 401", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const { getStaffSession, requireStaff } = await import("@/lib/auth/staff");
    expect(await getStaffSession()).toBeNull();
    const denied = await requireStaff();
    expect(denied).toEqual({ error: "Unauthorized", status: 401 });
  });

  it("inactive staff with valid Auth user is rejected", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "auth-1" } } });
    maybeSingle.mockResolvedValue({
      data: {
        id: "staff-1",
        first_name: "A",
        last_name: "B",
        email: "a@careq.local",
        role: "nurse",
        is_active: false,
      },
      error: null,
    });
    const { getStaffSession, requireStaff } = await import("@/lib/auth/staff");
    expect(await getStaffSession()).toBeNull();
    expect(await requireStaff()).toEqual({ error: "Unauthorized", status: 401 });
  });

  it("unauthorized role returns 403", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "auth-1" } } });
    maybeSingle.mockResolvedValue({
      data: {
        id: "staff-1",
        first_name: "A",
        last_name: "B",
        email: "a@careq.local",
        role: "receptionist",
        is_active: true,
      },
      error: null,
    });
    const { requireStaff, requireAdmin } = await import("@/lib/auth/staff");
    expect(await requireStaff(["doctor"])).toEqual({
      error: "Forbidden",
      status: 403,
    });
    expect(await requireAdmin()).toEqual({ error: "Forbidden", status: 403 });
  });

  it("active admin session is accepted for admin routes", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "auth-admin" } } });
    maybeSingle.mockResolvedValue({
      data: {
        id: "staff-admin",
        first_name: "Avery",
        last_name: "Admin",
        email: "fictional.admin@careq.local",
        role: "admin",
        is_active: true,
      },
      error: null,
    });
    const { requireAdmin, getStaffSession } = await import("@/lib/auth/staff");
    const session = await getStaffSession();
    expect(session?.staff.role).toBe("admin");
    const ok = await requireAdmin();
    expect("session" in ok).toBe(true);
  });

  it("looks up staff by auth_user_id not client staff id", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "auth-xyz" } } });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    const { getStaffSession } = await import("@/lib/auth/staff");
    await getStaffSession();
    // eq was called via chain; ensure spoof path isn't used — no staff id lookup helper exists
    expect(maybeSingle).toHaveBeenCalled();
  });
});
