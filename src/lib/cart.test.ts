import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));

const { combineLines, itemLimit } = await import("@/lib/cart");

const grips = { name: "Grip", values: ["G4", "G5"] };

describe("itemLimit", () => {
  it("allows up to the stock, capped at the per-order limit", () => {
    expect(itemLimit({ option: null, stock: 3 }, "")).toEqual({ ok: true, limit: 3 });
    expect(itemLimit({ option: null, stock: 40 }, "")).toEqual({ ok: true, limit: 10 });
  });

  it("refuses a sold-out product", () => {
    expect(itemLimit({ option: null, stock: 0 }, "")).toEqual({ ok: false, error: "SOLD_OUT" });
  });

  it("accepts only the product's own option values", () => {
    expect(itemLimit({ option: grips, stock: 5 }, "G5")).toEqual({ ok: true, limit: 5 });
    expect(itemLimit({ option: grips, stock: 5 }, "G9")).toEqual({ ok: false, error: "INVALID_OPTION" });
    expect(itemLimit({ option: grips, stock: 5 }, "")).toEqual({ ok: false, error: "INVALID_OPTION" });
  });

  it("refuses an option on a product that has none", () => {
    expect(itemLimit({ option: null, stock: 5 }, "G5")).toEqual({ ok: false, error: "INVALID_OPTION" });
  });
});

describe("combineLines", () => {
  it("adds up repeated product and option pairs, keeping other lines separate", () => {
    expect(
      combineLines([
        { slug: "racket", optionValue: "G4", quantity: 2 },
        { slug: "shuttles", optionValue: "", quantity: 1 },
        { slug: "racket", optionValue: "G4", quantity: 3 },
        { slug: "racket", optionValue: "G5", quantity: 1 },
      ]),
    ).toEqual([
      { slug: "racket", optionValue: "G4", quantity: 5 },
      { slug: "shuttles", optionValue: "", quantity: 1 },
      { slug: "racket", optionValue: "G5", quantity: 1 },
    ]);
  });
});
