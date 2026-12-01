"use server";

import { z } from "zod";
import { addItem, getCart, mergeGuestCart, removeItem, setItemQuantity, type CartError } from "@/lib/cart";
import { AppError } from "@/lib/errors";
import { requireUser } from "@/lib/guards";
import type { CartLine } from "@/lib/product";
import { cartItemKeySchema, cartItemSchema, guestCartSchema } from "@/lib/validators/cart";

export type CartActionResult = { ok: true; lines: CartLine[]; added?: number } | { ok: false; error: string };

const messages: Record<CartError | "INVALID_INPUT" | "UNAUTHORIZED" | "UNKNOWN", string> = {
  NOT_FOUND: "That item is no longer available.",
  INVALID_OPTION: "Choose one of the listed sizes.",
  SOLD_OUT: "Sorry, that item is sold out.",
  INVALID_INPUT: "Something about that request wasn't right. Please try again.",
  UNAUTHORIZED: "Please sign in again to update your bag.",
  UNKNOWN: "We couldn't update your bag. Please try again.",
};

// Every action: validate input, check the session, then call the cart module with the session's user id only.
async function run<S extends z.ZodType>(
  schema: S,
  input: unknown,
  action: (userId: string, data: z.infer<S>) => Promise<Awaited<ReturnType<typeof addItem>>>,
): Promise<CartActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: messages.INVALID_INPUT };
  try {
    const user = await requireUser();
    const result = await action(user.id, parsed.data);
    return result.ok ? result : { ok: false, error: messages[result.error] };
  } catch (error) {
    if (error instanceof AppError && error.code === "UNAUTHORIZED") return { ok: false, error: messages.UNAUTHORIZED };
    console.error("Cart action failed", error);
    return { ok: false, error: messages.UNKNOWN };
  }
}

export async function getCartAction() {
  return run(z.undefined(), undefined, async (userId) => ({ ok: true, lines: await getCart(userId) }));
}

export async function addCartItemAction(input: unknown) {
  return run(cartItemSchema, input, addItem);
}

export async function setCartItemQuantityAction(input: unknown) {
  return run(cartItemSchema, input, setItemQuantity);
}

export async function removeCartItemAction(input: unknown) {
  return run(cartItemKeySchema, input, removeItem);
}

export async function mergeGuestCartAction(input: unknown) {
  return run(guestCartSchema, input, mergeGuestCart);
}
