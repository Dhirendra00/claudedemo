import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const { requireAdmin, requireUser } = await import("@/lib/guards");
const { AppError } = await import("@/lib/errors");

const session = (role: string) => ({ user: { id: "user-a", role }, session: { id: "session-a" } });

beforeEach(() => {
  getSession.mockReset();
});

describe("requireUser", () => {
  it("rejects with UNAUTHORIZED when there is no session", async () => {
    getSession.mockResolvedValue(null);
    const error = await requireUser().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("returns the signed-in user", async () => {
    getSession.mockResolvedValue(session("user"));
    await expect(requireUser()).resolves.toMatchObject({ id: "user-a" });
  });
});

describe("requireAdmin", () => {
  it("rejects with UNAUTHORIZED when there is no session", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireAdmin()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects a signed-in non-admin with FORBIDDEN", async () => {
    getSession.mockResolvedValue(session("user"));
    const error = await requireAdmin().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });

  it("returns an admin", async () => {
    getSession.mockResolvedValue(session("admin"));
    await expect(requireAdmin()).resolves.toMatchObject({ id: "user-a", role: "admin" });
  });

  it("returns an admin whose role is a comma-separated list, as Better Auth stores several roles", async () => {
    getSession.mockResolvedValue(session("user,admin"));
    await expect(requireAdmin()).resolves.toMatchObject({ id: "user-a", role: "user,admin" });
  });

  it("rejects roles that only look like admin with FORBIDDEN", async () => {
    for (const role of ["superadmin", "Admin", "user,editor"]) {
      getSession.mockResolvedValue(session(role));
      await expect(requireAdmin()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
});
