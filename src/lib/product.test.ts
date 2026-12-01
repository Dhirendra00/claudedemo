import { describe, expect, it } from "vitest";
import { discountPercent, formatPrice, stockState } from "@/lib/product";
import { makeProduct } from "@/test/factories";

describe("formatPrice", () => {
  it("formats whole rupees with Indian digit grouping", () => {
    expect(formatPrice(125000)).toBe("Rs. 1,25,000");
  });
});

describe("discountPercent", () => {
  it("rounds the saving against the compare-at price", () => {
    expect(discountPercent(makeProduct({ price: 7500, compareAtPrice: 10000 }))).toBe(25);
  });

  it("is null without a higher compare-at price", () => {
    expect(discountPercent(makeProduct({ price: 7500 }))).toBeNull();
    expect(discountPercent(makeProduct({ price: 7500, compareAtPrice: 7500 }))).toBeNull();
  });
});

describe("stockState", () => {
  it("maps stock to sold out, low and in stock", () => {
    expect(stockState(makeProduct({ stock: 0 }))).toBe("out_of_stock");
    expect(stockState(makeProduct({ stock: 5 }))).toBe("low_stock");
    expect(stockState(makeProduct({ stock: 6 }))).toBe("in_stock");
  });
});
