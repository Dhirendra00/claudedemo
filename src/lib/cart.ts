import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { cartItems, products } from "@/db/schema";
import { cartLineId, cartQuantityLimit, type CartLine, type ProductOption } from "@/lib/product";
import type { CartItemInput, CartItemKey } from "@/lib/validators/cart";

export type CartError = "NOT_FOUND" | "INVALID_OPTION" | "SOLD_OUT";
export type CartResult = { ok: true; lines: CartLine[]; added?: number } | { ok: false; error: CartError };

type ItemLimit = { ok: true; limit: number } | { ok: false; error: CartError };

/** Checks the chosen option against the product and returns the most units one cart line may hold. */
export function itemLimit(product: { option: ProductOption | null; stock: number }, optionValue: string): ItemLimit {
  const validOption = product.option ? product.option.values.includes(optionValue) : optionValue === "";
  if (!validOption) return { ok: false, error: "INVALID_OPTION" };
  const limit = cartQuantityLimit(product.stock);
  if (limit === 0) return { ok: false, error: "SOLD_OUT" };
  return { ok: true, limit };
}

/** Adds up guest lines that share a product and option, keeping first-seen order. */
export function combineLines(lines: CartItemInput[]): CartItemInput[] {
  const combined = new Map<string, CartItemInput>();
  for (const line of lines) {
    const id = cartLineId(line.slug, line.optionValue);
    const existing = combined.get(id);
    combined.set(id, existing ? { ...existing, quantity: existing.quantity + line.quantity } : line);
  }
  return [...combined.values()];
}

async function findProducts(slugs: string[]) {
  const rows = await db.query.products.findMany({
    where: inArray(products.slug, slugs),
    columns: { id: true, slug: true, option: true },
    with: { stock: { columns: { quantity: true } } },
  });
  return rows.map((row) => ({ id: row.id, slug: row.slug, option: row.option, stock: row.stock?.quantity ?? 0 }));
}

function findCartRows(userId: string) {
  return db.query.cartItems.findMany({
    where: eq(cartItems.userId, userId),
    orderBy: asc(cartItems.createdAt),
    with: { product: { with: { stock: true } } },
  });
}

// Prices and stock always come from the product row, never from what the browser sent.
function toCartLine(row: Awaited<ReturnType<typeof findCartRows>>[number]): CartLine {
  const { product, optionValue } = row;
  return {
    id: cartLineId(product.slug, optionValue),
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    image: product.images[0],
    price: product.price,
    compareAtPrice: product.compareAtPrice ?? undefined,
    option: optionValue && product.option ? { name: product.option.name, value: optionValue } : undefined,
    quantity: row.quantity,
    maxQuantity: cartQuantityLimit(product.stock?.quantity ?? 0),
  };
}

function lineKey(userId: string, productId: string, optionValue: string) {
  return and(eq(cartItems.userId, userId), eq(cartItems.productId, productId), eq(cartItems.optionValue, optionValue));
}

function saveQuantity(userId: string, productId: string, optionValue: string, quantity: number) {
  return db
    .insert(cartItems)
    .values({ userId, productId, optionValue, quantity })
    .onConflictDoUpdate({
      target: [cartItems.userId, cartItems.productId, cartItems.optionValue],
      set: { quantity, updatedAt: new Date() },
    });
}

export async function getCart(userId: string): Promise<CartLine[]> {
  const rows = await findCartRows(userId);
  return rows.map(toCartLine);
}

export async function addItem(userId: string, input: CartItemInput): Promise<CartResult> {
  const [product] = await findProducts([input.slug]);
  if (!product) return { ok: false, error: "NOT_FOUND" };
  const check = itemLimit(product, input.optionValue);
  if (!check.ok) return check;

  const existing = await db.query.cartItems.findFirst({
    where: lineKey(userId, product.id, input.optionValue),
    columns: { quantity: true },
  });
  const before = existing?.quantity ?? 0;
  const after = Math.min(check.limit, before + input.quantity);
  if (after > before) await saveQuantity(userId, product.id, input.optionValue, after);
  return { ok: true, lines: await getCart(userId), added: Math.max(0, after - before) };
}

export async function setItemQuantity(userId: string, input: CartItemInput): Promise<CartResult> {
  const [product] = await findProducts([input.slug]);
  if (!product) return { ok: false, error: "NOT_FOUND" };
  const check = itemLimit(product, input.optionValue);
  if (!check.ok) return check;

  await db
    .update(cartItems)
    .set({ quantity: Math.min(input.quantity, check.limit) })
    .where(lineKey(userId, product.id, input.optionValue));
  return { ok: true, lines: await getCart(userId) };
}

export async function removeItem(userId: string, key: CartItemKey): Promise<CartResult> {
  const [product] = await findProducts([key.slug]);
  if (product) await db.delete(cartItems).where(lineKey(userId, product.id, key.optionValue));
  return { ok: true, lines: await getCart(userId) };
}

/** Moves a guest bag into the account at sign-in. Lines that are unknown, invalid or sold out are dropped. */
export async function mergeGuestCart(userId: string, lines: CartItemInput[]): Promise<CartResult> {
  const guestLines = combineLines(lines);
  if (guestLines.length === 0) return { ok: true, lines: await getCart(userId) };

  const found = await findProducts([...new Set(guestLines.map((line) => line.slug))]);
  const bySlug = new Map(found.map((product) => [product.slug, product]));
  const existing = await db.query.cartItems.findMany({
    where: eq(cartItems.userId, userId),
    columns: { productId: true, optionValue: true, quantity: true },
  });
  const current = new Map(existing.map((row) => [`${row.productId}::${row.optionValue}`, row.quantity]));

  const writes = [];
  for (const line of guestLines) {
    const product = bySlug.get(line.slug);
    if (!product) continue;
    const check = itemLimit(product, line.optionValue);
    if (!check.ok) continue;
    const before = current.get(`${product.id}::${line.optionValue}`) ?? 0;
    const after = Math.min(check.limit, before + line.quantity);
    if (after > before) writes.push(saveQuantity(userId, product.id, line.optionValue, after));
  }
  // neon-http has no transactions; a batch applies every write or none.
  if (writes.length > 0) await db.batch(writes as [(typeof writes)[number], ...(typeof writes)[number][]]);
  return { ok: true, lines: await getCart(userId) };
}
