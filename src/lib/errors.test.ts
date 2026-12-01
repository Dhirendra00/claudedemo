import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError, toActionResult } from "@/lib/errors";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("toActionResult", () => {
  it("returns the data when the work succeeds", async () => {
    await expect(toActionResult(async () => ({ orderNumber: "RPN-10234" }))).resolves.toEqual({
      ok: true,
      data: { orderNumber: "RPN-10234" },
    });
  });

  it("maps an AppError to its code and message", async () => {
    const result = await toActionResult(async () => {
      throw new AppError("OUT_OF_STOCK", "Sorry, that size is sold out.");
    });
    expect(result).toEqual({ ok: false, error: { code: "OUT_OF_STOCK", message: "Sorry, that size is sold out." } });
  });

  it("maps a Zod error to VALIDATION", async () => {
    const result = await toActionResult(async () => z.object({ quantity: z.number() }).parse({ quantity: "two" }));
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("maps an unknown error to INTERNAL with a generic message, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await toActionResult(async () => {
      throw new Error('relation "orders" does not exist');
    });
    expect(result).toEqual({
      ok: false,
      error: { code: "INTERNAL", message: "Something went wrong. Please try again." },
    });
    expect(log).toHaveBeenCalledOnce();
  });
});
