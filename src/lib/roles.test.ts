import { describe, expect, it } from "vitest";
import { isAdmin } from "@/lib/roles";

describe("isAdmin", () => {
  it("accepts the admin role on its own or in Better Auth's comma-separated list", () => {
    expect(isAdmin("admin")).toBe(true);
    expect(isAdmin("user,admin")).toBe(true);
    expect(isAdmin("admin,user")).toBe(true);
  });

  it("refuses every role without an exact admin entry", () => {
    for (const role of ["user", "", null, undefined, "Admin", "superadmin", "administrator", "user,editor"]) {
      expect(isAdmin(role)).toBe(false);
    }
  });
});
