import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/validators/redirect";

describe("safeRedirectPath", () => {
  it("keeps same-site paths, with their query and hash", () => {
    for (const path of ["/admin", "/admin/orders?status=pending", "/products/tournament-feather-shuttles#specs", "/"]) {
      expect(safeRedirectPath(path)).toBe(path);
    }
  });

  it("falls back to the account page when there is no usable value", () => {
    for (const value of [undefined, null, "", ["/admin"], 42]) {
      expect(safeRedirectPath(value)).toBe("/account");
    }
  });

  it("rejects full URLs and protocol-relative or backslash tricks that leave the site", () => {
    for (const value of [
      "https://evil.example",
      "http:/evil.example",
      "javascript:alert(1)",
      "admin",
      "//evil.example",
      "///evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "/admin\\..\\evil",
    ]) {
      expect(safeRedirectPath(value)).toBe("/account");
    }
  });

  it("rejects control characters that browsers strip, which could turn /\\t/ into //", () => {
    for (const value of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/admin\u0000"]) {
      expect(safeRedirectPath(value)).toBe("/account");
    }
  });

  it("does not send the user back to the sign-in or sign-up pages", () => {
    expect(safeRedirectPath("/sign-in")).toBe("/account");
    expect(safeRedirectPath("/sign-up?redirect=/admin")).toBe("/account");
  });

  it("rejects very long values", () => {
    expect(safeRedirectPath(`/${"a".repeat(600)}`)).toBe("/account");
  });
});
