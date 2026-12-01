import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";

const cart = vi.hoisted(() => ({
  addItem: vi.fn(),
  getCart: vi.fn(),
  mergeGuestCart: vi.fn(),
  removeItem: vi.fn(),
  setItemQuantity: vi.fn(),
}));
const guards = vi.hoisted(() => ({ requireUser: vi.fn() }));

vi.mock("@/lib/cart", () => cart);
vi.mock("@/lib/guards", () => guards);

const { addCartItemAction, getCartAction, mergeGuestCartAction, removeCartItemAction, setCartItemQuantityAction } =
  await import("@/app/cart/actions");

const line = { slug: "astrox-88d", optionValue: "G5", quantity: 2 };

beforeEach(() => {
  vi.resetAllMocks();
  guards.requireUser.mockResolvedValue({ id: "user-a" });
  cart.addItem.mockResolvedValue({ ok: true, lines: [], added: 2 });
});

describe("cart actions", () => {
  it("adds an item for the signed-in user", async () => {
    await expect(addCartItemAction(line)).resolves.toEqual({ ok: true, lines: [], added: 2 });
    expect(cart.addItem).toHaveBeenCalledWith("user-a", line);
  });

  it("refuses a signed-out shopper without touching the cart", async () => {
    guards.requireUser.mockRejectedValue(new AppError("UNAUTHORIZED", "Please sign in."));
    const result = await addCartItemAction(line);
    expect(result).toEqual({ ok: false, error: "Please sign in again to update your bag." });
    expect(cart.addItem).not.toHaveBeenCalled();
  });

  it("rejects a price sent from the browser", async () => {
    const result = await addCartItemAction({ ...line, price: 1 });
    expect(result.ok).toBe(false);
    expect(cart.addItem).not.toHaveBeenCalled();
  });

  it("ignores another user's id and only uses the session's", async () => {
    const result = await setCartItemQuantityAction({ ...line, userId: "user-b" });
    expect(result.ok).toBe(false);
    expect(cart.setItemQuantity).not.toHaveBeenCalled();

    cart.removeItem.mockResolvedValue({ ok: true, lines: [] });
    await removeCartItemAction({ slug: line.slug, optionValue: line.optionValue });
    expect(cart.removeItem).toHaveBeenCalledWith("user-a", { slug: line.slug, optionValue: line.optionValue });
  });

  it.each([
    ["zero quantity", { ...line, quantity: 0 }],
    ["over the per-order limit", { ...line, quantity: 11 }],
    ["fractional quantity", { ...line, quantity: 1.5 }],
    ["malformed slug", { ...line, slug: "../admin" }],
    ["missing slug", { optionValue: "", quantity: 1 }],
    ["not an object", "astrox-88d"],
  ])("rejects invalid input: %s", async (_name, input) => {
    const result = await addCartItemAction(input);
    expect(result).toEqual({ ok: false, error: "Something about that request wasn't right. Please try again." });
    expect(guards.requireUser).not.toHaveBeenCalled();
    expect(cart.addItem).not.toHaveBeenCalled();
  });

  it("turns a sold-out result into a short message", async () => {
    cart.addItem.mockResolvedValue({ ok: false, error: "SOLD_OUT" });
    await expect(addCartItemAction(line)).resolves.toEqual({ ok: false, error: "Sorry, that item is sold out." });
  });

  it("hides internal errors from the shopper", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    cart.getCart.mockRejectedValue(new Error('relation "cart_items" does not exist'));
    await expect(getCartAction()).resolves.toEqual({ ok: false, error: "We couldn't update your bag. Please try again." });
  });

  it("caps the guest bag merged at sign-in", async () => {
    const tooMany = Array.from({ length: 51 }, () => line);
    expect((await mergeGuestCartAction(tooMany)).ok).toBe(false);
    expect(cart.mergeGuestCart).not.toHaveBeenCalled();

    cart.mergeGuestCart.mockResolvedValue({ ok: true, lines: [] });
    await mergeGuestCartAction([line]);
    expect(cart.mergeGuestCart).toHaveBeenCalledWith("user-a", [line]);
  });
});
