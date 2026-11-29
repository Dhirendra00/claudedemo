// The shopping bag for client components. Guests keep it in localStorage, holding a snapshot of
// each product as it was when added. Signed-in shoppers' bags live in the database and go through
// the Server Actions in `@/app/cart/actions`, which re-read prices and stock on every change.
// At sign-in the guest bag is merged into the account and cleared from the browser.
// Only import this from client components.

import { useEffect, useSyncExternalStore } from "react";
import {
  addCartItemAction,
  getCartAction,
  mergeGuestCartAction,
  removeCartItemAction,
  setCartItemQuantityAction,
  type CartActionResult,
} from "@/app/cart/actions";
import { authClient } from "@/lib/auth-client";
import { cartLineId, cartQuantityLimit, type CartLine, type Product } from "@/lib/product";

const STORAGE_KEY = "rpn-cart-v1";
const EMPTY: CartLine[] = [];

/** `undefined` until the session is known, `null` for a guest, otherwise the signed-in user's id. */
let owner: string | null | undefined;
let guestLines: CartLine[] | null = null;
let accountLines: CartLine[] | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function readGuest(): CartLine[] {
  if (guestLines) return guestLines;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    guestLines = Array.isArray(parsed) ? (parsed as CartLine[]) : EMPTY;
  } catch {
    guestLines = EMPTY;
  }
  return guestLines;
}

function writeGuest(next: CartLine[]) {
  guestLines = next;
  try {
    if (next.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or blocked (private mode); the bag still works for this page view.
  }
  notify();
}

function read(): CartLine[] {
  if (owner === undefined) return EMPTY;
  if (owner === null) return readGuest();
  return accountLines ?? EMPTY;
}

function isReady() {
  return owner === null || (typeof owner === "string" && accountLines !== null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Keep tabs in sync: another tab changed the guest bag.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    guestLines = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Applies a Server Action result to the account bag, unless the shopper has changed since it was sent.
 * After a failure it reloads the bag, so an optimistic change that the server refused is undone.
 */
async function applyAccountResult(userId: string, result: CartActionResult) {
  const final = result.ok ? result : await getCartAction();
  if (owner !== userId) return;
  accountLines = final.ok ? final.lines : (accountLines ?? EMPTY);
  notify();
}

async function switchOwner(next: string | null) {
  if (next === owner) return;
  owner = next;
  accountLines = null;
  notify();
  if (next === null) return;

  const guest = readGuest();
  if (guest.length === 0) {
    await applyAccountResult(next, await getCartAction());
    return;
  }
  const result = await mergeGuestCartAction(
    guest.map((line) => ({ slug: line.slug, optionValue: line.option?.value ?? "", quantity: line.quantity })),
  );
  // Keep the guest bag if the merge failed, so nothing is lost; it merges again on the next sign-in.
  if (result.ok) writeGuest(EMPTY);
  await applyAccountResult(next, result);
}

const noopSubscribe = () => () => {};

export function useCart() {
  const session = authClient.useSession();
  const sessionUserId = session.isPending ? undefined : (session.data?.user.id ?? null);
  useEffect(() => {
    if (sessionUserId !== undefined) void switchOwner(sessionUserId);
  }, [sessionUserId]);

  const items = useSyncExternalStore(subscribe, read, () => EMPTY);
  // False during server render, hydration and the first account load, so pages don't flash "empty".
  const ready = useSyncExternalStore(subscribe, isReady, () => false);
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const count = items.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = items.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const savings = items.reduce(
    (sum, line) => sum + (line.compareAtPrice ? (line.compareAtPrice - line.price) * line.quantity : 0),
    0,
  );
  return { items, ready: mounted && ready, count, subtotal, savings };
}

type AddableProduct = Pick<Product, "slug" | "name" | "brand" | "images" | "price" | "compareAtPrice" | "stock" | "option">;

export type AddToCartResult = { added: number } | { error: string };

/** Adds to the bag, merging with an existing line. `added` is the quantity actually added (0 if at the limit). */
export async function addToCart(product: AddableProduct, quantity: number, optionValue?: string): Promise<AddToCartResult> {
  if (typeof owner === "string") {
    const userId = owner;
    const result = await addCartItemAction({ slug: product.slug, optionValue: optionValue ?? "", quantity });
    await applyAccountResult(userId, result);
    return result.ok ? { added: result.added ?? 0 } : { error: result.error };
  }

  const current = readGuest();
  const id = cartLineId(product.slug, optionValue);
  const maxQuantity = cartQuantityLimit(product.stock);
  const existing = current.find((line) => line.id === id);
  const before = existing?.quantity ?? 0;
  const after = Math.min(maxQuantity, before + quantity);
  if (after <= before) return { added: 0 };

  const line: CartLine = existing
    ? { ...existing, quantity: after, maxQuantity, price: product.price, compareAtPrice: product.compareAtPrice }
    : {
        id,
        slug: product.slug,
        name: product.name,
        brand: product.brand,
        image: product.images[0],
        price: product.price,
        compareAtPrice: product.compareAtPrice,
        option: optionValue && product.option ? { name: product.option.name, value: optionValue } : undefined,
        quantity: after,
        maxQuantity,
      };
  writeGuest(existing ? current.map((l) => (l.id === id ? line : l)) : [...current, line]);
  return { added: after - before };
}

export async function setLineQuantity(line: CartLine, quantity: number) {
  const next = Math.max(1, Math.min(line.maxQuantity, quantity));
  if (typeof owner === "string") {
    const userId = owner;
    // Show the change straight away; the server's answer replaces it.
    accountLines = (accountLines ?? EMPTY).map((l) => (l.id === line.id ? { ...l, quantity: next } : l));
    notify();
    await applyAccountResult(
      userId,
      await setCartItemQuantityAction({ slug: line.slug, optionValue: line.option?.value ?? "", quantity: next }),
    );
    return;
  }
  writeGuest(readGuest().map((l) => (l.id === line.id ? { ...l, quantity: next } : l)));
}

export async function removeLine(line: CartLine) {
  if (typeof owner === "string") {
    const userId = owner;
    accountLines = (accountLines ?? EMPTY).filter((l) => l.id !== line.id);
    notify();
    await applyAccountResult(userId, await removeCartItemAction({ slug: line.slug, optionValue: line.option?.value ?? "" }));
    return;
  }
  writeGuest(readGuest().filter((l) => l.id !== line.id));
}
