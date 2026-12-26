import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { cartItems, carts, dishes, restaurants, type Cart, type User } from "../db/schema";
import { DomainError } from "./errors";
import { estimateEta } from "./geo";
import { activeMaxTotal, constraintsAreStale, dinerSummary, safetyProfile } from "./profile";
import { blockReason, describeBlock, normalizeAllergens, pendingUntracked } from "./safety";

export const MAX_QUANTITY = 50;

/** Creates the cart if needed and locks it, so concurrent edits and orders run one at a time. */
export async function lockCart(tx: Db, userId: string): Promise<Cart> {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

export async function loadLines(db: Db, userId: string) {
  return db
    .select({ dish: dishes, restaurant: restaurants, quantity: cartItems.quantity })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.userId, userId))
    .orderBy(cartItems.addedAt, cartItems.dishId);
}

export type CartLine = Awaited<ReturnType<typeof loadLines>>[number];

export const cartTotal = (lines: CartLine[]) =>
  lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0);

export function cartView(user: User, cart: Cart | null, lines: CartLine[]) {
  const total = cartTotal(lines);
  const restaurant = lines[0]?.restaurant ?? null;
  const eta = restaurant ? estimateEta(restaurant, user, lines.map((l) => l.dish.prepMinutes)) : null;
  const orderLimit = activeMaxTotal(cart);
  const limit = orderLimit ?? user.budget;
  const warnings: string[] = [];
  if (limit !== null && total > limit) {
    warnings.push(
      orderLimit !== null
        ? `The total of ₹${total} is over the ₹${limit} limit set for this order.`
        : `The total of ₹${total} is over the user's usual budget of ₹${limit}. Tell them before ordering.`,
    );
  }
  return {
    restaurant: restaurant && {
      restaurant_id: restaurant.id,
      name: restaurant.name,
      is_open: restaurant.isOpen,
    },
    items: lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      veg_type: l.dish.vegType,
      spice_level: l.dish.spiceLevel,
      allergens: l.dish.allergens ?? [],
      quantity: l.quantity,
      unit_price: l.dish.price,
      line_total: l.dish.price * l.quantity,
    })),
    item_count: lines.reduce((n, l) => n + l.quantity, 0),
    total,
    budget: { limit, source: orderLimit !== null ? "order" : limit !== null ? "profile" : "none", within: limit === null || total <= limit },
    avoiding: dinerSummary(user, cart).avoiding,
    eta_minutes: eta?.totalMinutes ?? null,
    warnings,
  };
}

export async function viewCart(db: Db, user: User) {
  const [[cart], lines] = await Promise.all([
    db.select().from(carts).where(eq(carts.userId, user.id)).limit(1),
    loadLines(db, user.id),
  ]);
  return cartView(user, cart ?? null, lines);
}

export interface CartChange {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
  avoid_allergens?: string[];
  accept_unverified_allergens?: boolean;
  /** Undefined leaves the limit alone; null removes it. */
  max_total?: number | null;
}

/**
 * The only way anything enters a cart. Every rule is checked against fresh database
 * rows, and a failed rule rolls the whole change back.
 */
export async function changeCart(db: Db, user: User, change: CartChange) {
  const quantity = change.quantity ?? 1;
  const mode = change.mode ?? "add";
  if (!Number.isInteger(quantity) || quantity < (mode === "set" ? 0 : 1) || quantity > MAX_QUANTITY) {
    throw new DomainError(
      "VALIDATION",
      `Quantity must be a whole number from ${mode === "set" ? 0 : 1} to ${MAX_QUANTITY}.`,
    );
  }

  // Saved first and on its own: an allergy the user stated must stick even if this dish is refused.
  await setConstraints(db, user, change);

  return db.transaction(async (tx0) => {
    const tx = tx0 as unknown as Db;
    const cart = await lockCart(tx, user.id);
    const lines = await loadLines(tx, user.id);
    const existing = lines.find((l) => l.dish.id === change.dish_id);

    if (mode === "set" && quantity === 0) {
      if (!existing) throw new DomainError("NOT_FOUND", `${change.dish_id} is not in the cart.`);
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, change.dish_id)));
      const rest = lines.filter((l) => l !== existing);
      await touch(tx, user.id, rest.length ? cart.restaurantId : null);
      return cartView(user, { ...cart, updatedAt: new Date() }, rest);
    }

    const [row] = await tx
      .select({ dish: dishes, restaurant: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(dishes.id, change.dish_id))
      .limit(1);
    if (!row) throw new DomainError("NOT_FOUND", `There is no dish with id ${change.dish_id}.`);
    const { dish, restaurant } = row;

    if (!restaurant.isOpen) {
      throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`);
    }
    if (restaurant.city !== user.city) {
      throw new DomainError(
        "OUT_OF_DELIVERY_AREA",
        `${restaurant.name} is in ${restaurant.city} and does not deliver to ${user.city}.`,
      );
    }
    const safety = safetyProfile(user, cart);
    const reason = blockReason(safety, dish);
    if (reason) {
      throw new DomainError(
        reason.kind === "diet" ? "DIET_BLOCKED" : "ALLERGEN_BLOCKED",
        `${dish.name} was not added because it ${describeBlock(reason)}. This cannot be overridden; suggest another dish.`,
        reason.kind === "allergen" ? { allergens: reason.allergens } : {},
      );
    }
    const unverified = pendingUntracked(safety);
    if (unverified.length) {
      throw new DomainError(
        "ALLERGEN_UNVERIFIABLE",
        `The user avoids ${unverified.join(", ")}, which our menu data does not track, so ${dish.name} cannot be confirmed safe. ` +
          "Tell the user. Retry with accept_unverified_allergens only if they explicitly accept the risk.",
        { unverifiable_allergens: unverified },
      );
    }

    const elsewhere = lines.filter((l) => l.restaurant.id !== restaurant.id);
    if (elsewhere.length && !change.replace_cart) {
      throw new DomainError(
        "CART_HAS_OTHER_RESTAURANT",
        `The cart has items from ${elsewhere[0]!.restaurant.name}. One order covers one restaurant. ` +
          "Ask the user, then retry with replace_cart to start a new cart.",
        { current_restaurant: elsewhere[0]!.restaurant.name },
      );
    }
    const keep = elsewhere.length ? [] : lines;
    if (elsewhere.length) await tx.delete(cartItems).where(eq(cartItems.userId, user.id));

    const nextQuantity = mode === "set" ? quantity : (existing?.quantity ?? 0) + quantity;
    if (nextQuantity > MAX_QUANTITY) {
      throw new DomainError("VALIDATION", `An order can have at most ${MAX_QUANTITY} of one dish.`);
    }
    const nextLines = existing
      ? keep.map((l) => (l.dish.id === dish.id ? { ...l, dish, quantity: nextQuantity } : l))
      : [...keep, { dish, restaurant, quantity: nextQuantity }];

    const before = cartTotal(keep);
    const after = cartTotal(nextLines);
    // Reducing an over-limit cart is always allowed.
    if (cart.maxTotal !== null && after > cart.maxTotal && after > before) {
      throw new DomainError(
        "BUDGET_EXCEEDED",
        `That would bring the total to ₹${after}, over the ₹${cart.maxTotal} limit the user set for this order.`,
        { total: after, limit: cart.maxTotal },
      );
    }

    await tx
      .insert(cartItems)
      .values({ userId: user.id, dishId: dish.id, quantity: nextQuantity })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.dishId],
        set: { quantity: nextQuantity },
      });
    await touch(tx, user.id, restaurant.id);
    return cartView(user, { ...cart, updatedAt: new Date() }, nextLines);
  });
}

async function touch(tx: Db, userId: string, restaurantId: string | null) {
  await tx.update(carts).set({ restaurantId, updatedAt: new Date() }).where(eq(carts.userId, userId));
}

/** Records limits stated for this order. Allergies are only ever added to. */
export async function setConstraints(
  db: Db,
  user: User,
  input: Pick<CartChange, "avoid_allergens" | "accept_unverified_allergens" | "max_total">,
): Promise<void> {
  const { tracked, untracked } = normalizeAllergens(input.avoid_allergens ?? []);
  await db.transaction(async (tx0) => {
    const tx = tx0 as unknown as Db;
    const cart = await lockCart(tx, user.id);
    const stale = constraintsAreStale(cart);
    const nothingNew =
      !tracked.length && !untracked.length && !input.accept_unverified_allergens && input.max_total === undefined;
    if (nothingNew && !stale) return;

    const union = (a: string[], b: string[]) => [...new Set([...(stale ? [] : a), ...b])];
    const allUntracked = union(cart.untrackedAllergens, untracked);
    await tx
      .update(carts)
      .set({
        avoidAllergens: union(cart.avoidAllergens, tracked),
        untrackedAllergens: allUntracked,
        acceptedUntracked: input.accept_unverified_allergens
          ? [...new Set([...allUntracked, ...user.untrackedAllergens])]
          : union(cart.acceptedUntracked, []),
        maxTotal: input.max_total !== undefined ? input.max_total : stale ? null : cart.maxTotal,
        updatedAt: new Date(),
      })
      .where(eq(carts.userId, user.id));
  });
}

export async function clearCart(db: Db, user: User) {
  await db.delete(cartItems).where(eq(cartItems.userId, user.id));
  await db
    .update(carts)
    .set({ restaurantId: null, updatedAt: sql`now()` })
    .where(eq(carts.userId, user.id));
  return viewCart(db, user);
}
