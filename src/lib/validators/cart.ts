import { z } from "zod";
import { MAX_PER_ORDER } from "@/lib/product";

/** Most lines accepted when a guest bag is merged into an account at sign-in. */
export const MAX_GUEST_LINES = 50;

const slug = z.string().trim().min(1).max(120).regex(/^[a-z0-9-]+$/);
const optionValue = z.string().trim().max(40).default("");
const quantity = z.coerce.number().int().min(1).max(MAX_PER_ORDER);

export const cartItemKeySchema = z.object({ slug, optionValue }).strict();

export const cartItemSchema = z.object({ slug, optionValue, quantity }).strict();

export const guestCartSchema = z.array(cartItemSchema).max(MAX_GUEST_LINES);

export type CartItemKey = z.infer<typeof cartItemKeySchema>;
export type CartItemInput = z.infer<typeof cartItemSchema>;
