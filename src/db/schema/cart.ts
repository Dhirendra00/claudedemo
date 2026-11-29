import { relations, sql } from "drizzle-orm";
import { check, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { products, timestamps } from "./catalog";

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Chosen grip or shoe size; empty string when the product has no option. */
    optionValue: text("option_value").notNull().default(""),
    quantity: integer("quantity").notNull(),
    ...timestamps,
  },
  (table) => [
    unique("cart_items_user_product_option_unique").on(table.userId, table.productId, table.optionValue),
    // Upper bound matches MAX_PER_ORDER in src/lib/product.ts.
    check("cart_items_quantity_range", sql`${table.quantity} between 1 and 10`),
  ],
);

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  user: one(user, { fields: [cartItems.userId], references: [user.id] }),
  product: one(products, { fields: [cartItems.productId], references: [products.id] }),
}));
