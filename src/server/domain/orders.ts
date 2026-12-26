import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  cartItems,
  carts,
  confirmations,
  orderEvents,
  orderItems,
  orders,
  restaurants,
  type Cart,
  type Order,
  type User,
} from "../db/schema";
import { cartTotal, cartView, loadLines, lockCart, type CartLine } from "./cart";
import { DomainError } from "./errors";
import { estimateEta } from "./geo";
import { orderId, secretToken, sha256 } from "./ids";
import { dueTransitions, isCancellable, isFinal, nextUpdateAt } from "./order-machine";
import { activeMaxTotal, dinerSummary, safetyProfile } from "./profile";
import { blockReason, describeBlock, pendingUntracked } from "./safety";

/** Above this total, one "yes" is not enough. */
export const HIGH_VALUE_THRESHOLD = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

/** Fingerprint of everything the user saw in the preview. Any change invalidates it. */
function snapshotHash(user: User, cart: Cart, lines: CartLine[]): string {
  return sha256(
    JSON.stringify({
      user: user.id,
      address: [user.address, user.lat, user.lng],
      diet: user.diet,
      avoid: dinerSummary(user, cart).avoiding.sort(),
      maxTotal: activeMaxTotal(cart),
      items: lines
        .map((l) => [l.dish.id, l.quantity, l.dish.price, l.restaurant.id])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    }),
  );
}

/** Rechecks every rule. Carts can go stale: restaurants close and profiles change. */
function assertOrderable(user: User, cart: Cart, lines: CartLine[]): void {
  const restaurant = lines[0]?.restaurant;
  if (!restaurant) throw new DomainError("CART_EMPTY", "The cart is empty.");
  if (!restaurant.isOpen) {
    throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`);
  }
  if (restaurant.city !== user.city) {
    throw new DomainError("OUT_OF_DELIVERY_AREA", `${restaurant.name} does not deliver to ${user.city}.`);
  }
  const safety = safetyProfile(user, cart);
  for (const { dish } of lines) {
    const reason = blockReason(safety, dish);
    if (reason) {
      throw new DomainError(
        reason.kind === "diet" ? "DIET_BLOCKED" : "ALLERGEN_BLOCKED",
        `${dish.name} ${describeBlock(reason)}. Remove it before ordering.`,
        { dish_id: dish.id },
      );
    }
  }
  const unverified = pendingUntracked(safety);
  if (unverified.length) {
    throw new DomainError(
      "ALLERGEN_UNVERIFIABLE",
      `The user avoids ${unverified.join(", ")}, which our menu data does not track. They must accept that first.`,
      { unverifiable_allergens: unverified },
    );
  }
  const total = cartTotal(lines);
  const limit = activeMaxTotal(cart);
  if (limit !== null && total > limit) {
    throw new DomainError("BUDGET_EXCEEDED", `₹${total} is over the ₹${limit} limit for this order.`, {
      total,
      limit,
    });
  }
}

async function issueConfirmation(tx: Db, user: User, hash: string, total: number, stage: 1 | 2) {
  const id = secretToken("cnf");
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  await tx.insert(confirmations).values({ id, userId: user.id, stage, snapshotHash: hash, total, expiresAt });
  return { id, expiresAt };
}

export async function previewOrder(db: Db, user: User) {
  return db.transaction(async (tx0) => {
    const tx = tx0 as unknown as Db;
    const cart = await lockCart(tx, user.id);
    const lines = await loadLines(tx, user.id);
    assertOrderable(user, cart, lines);
    const view = cartView(user, cart, lines);
    const confirmation = await issueConfirmation(tx, user, snapshotHash(user, cart, lines), view.total, 1);
    const highValue = view.total > HIGH_VALUE_THRESHOLD;
    return {
      confirmation_id: confirmation.id,
      expires_at: confirmation.expiresAt.toISOString(),
      restaurant: view.restaurant!,
      items: view.items,
      total: view.total,
      delivery_address: user.address,
      eta_minutes: view.eta_minutes!,
      requires_second_confirmation: highValue,
      warnings: highValue
        ? [...view.warnings, `This order is above ₹${HIGH_VALUE_THRESHOLD}, so it needs a second confirmation.`]
        : view.warnings,
      next_step:
        "Show this preview to the user and ask for a clear yes. Call place_order with confirmation_id only after they agree.",
    };
  });
}

const CONFIRMATION_HINT = "Call preview_order and ask the user to confirm again.";

export async function placeOrder(db: Db, user: User, confirmationId: string) {
  return db.transaction(async (tx0) => {
    const tx = tx0 as unknown as Db;
    const now = new Date();
    const cart = await lockCart(tx, user.id);

    // Atomic claim: of two simultaneous calls, exactly one gets the row back.
    const [claimed] = await tx
      .update(confirmations)
      .set({ consumedAt: now })
      .where(
        and(
          eq(confirmations.id, confirmationId),
          eq(confirmations.userId, user.id),
          isNull(confirmations.consumedAt),
          gt(confirmations.expiresAt, now),
        ),
      )
      .returning();
    if (!claimed) throw await explainRejectedConfirmation(tx, user, confirmationId);

    const lines = await loadLines(tx, user.id);
    assertOrderable(user, cart, lines);
    const hash = snapshotHash(user, cart, lines);
    if (hash !== claimed.snapshotHash) {
      throw new DomainError("CART_CHANGED", `The cart changed after the preview. ${CONFIRMATION_HINT}`);
    }

    const total = cartTotal(lines);
    if (total > HIGH_VALUE_THRESHOLD && claimed.stage < 2) {
      const second = await issueConfirmation(tx, user, hash, total, 2);
      return {
        status: "second_confirmation_required" as const,
        order: null,
        confirmation_id: second.id,
        expires_at: second.expiresAt.toISOString(),
        message:
          `No order has been placed. ₹${total} is above ₹${HIGH_VALUE_THRESHOLD}, so ask the user to confirm once more. ` +
          "Only if they say yes again, call place_order with this new confirmation_id.",
      };
    }

    const restaurant = lines[0]!.restaurant;
    const eta = estimateEta(restaurant, user, lines.map((l) => l.dish.prepMinutes));
    const [order] = await tx
      .insert(orders)
      .values({
        id: orderId(),
        userId: user.id,
        restaurantId: restaurant.id,
        confirmationId,
        total,
        address: user.address,
        etaMinutes: eta.totalMinutes,
        placedAt: now,
        updatedAt: now,
      })
      .returning();
    await tx.insert(orderItems).values(
      lines.map((l) => ({
        orderId: order!.id,
        dishId: l.dish.id,
        name: l.dish.name,
        price: l.dish.price,
        quantity: l.quantity,
      })),
    );
    await tx.insert(orderEvents).values({ orderId: order!.id, status: "PLACED", at: now });
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, maxTotal: null, updatedAt: now })
      .where(eq(carts.userId, user.id));

    return {
      status: "placed" as const,
      order: await orderView(tx, order!),
      confirmation_id: null,
      expires_at: null,
      message: `Order ${order!.id} is placed with ${restaurant.name}. Estimated delivery in ${eta.totalMinutes} minutes.`,
    };
  });
}

async function explainRejectedConfirmation(tx: Db, user: User, id: string): Promise<DomainError> {
  const [row] = await tx
    .select()
    .from(confirmations)
    .where(and(eq(confirmations.id, id), eq(confirmations.userId, user.id)))
    .limit(1);
  // Another user's id looks exactly like one that never existed.
  if (!row) {
    return new DomainError("CONFIRMATION_INVALID", `That confirmation id is not valid. ${CONFIRMATION_HINT}`);
  }
  if (row.consumedAt) {
    const [order] = await tx.select().from(orders).where(eq(orders.confirmationId, id)).limit(1);
    return new DomainError(
      "CONFIRMATION_USED",
      order
        ? `That confirmation was already used for order ${order.id}. No second order was placed.`
        : `That confirmation was already used. ${CONFIRMATION_HINT}`,
      order ? { order_id: order.id } : {},
    );
  }
  return new DomainError("CONFIRMATION_EXPIRED", `That confirmation has expired. ${CONFIRMATION_HINT}`);
}

async function orderView(db: Db, order: Order) {
  const [[restaurant], items, events] = await Promise.all([
    db.select().from(restaurants).where(eq(restaurants.id, order.restaurantId)).limit(1),
    db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
    db.select().from(orderEvents).where(eq(orderEvents.orderId, order.id)).orderBy(orderEvents.at),
  ]);
  return {
    order_id: order.id,
    status: order.status,
    restaurant: { restaurant_id: restaurant!.id, name: restaurant!.name },
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.name,
      quantity: i.quantity,
      unit_price: i.price,
      line_total: i.price * i.quantity,
    })),
    total: order.total,
    delivery_address: order.address,
    eta_minutes: order.etaMinutes,
    placed_at: order.placedAt.toISOString(),
    can_cancel: isCancellable(order.status),
    is_final: isFinal(order.status),
    next_update_at: nextUpdateAt(order)?.toISOString() ?? null,
    history: events.map((e) => ({ status: e.status, at: e.at.toISOString() })),
  };
}

export type OrderView = Awaited<ReturnType<typeof orderView>>;

/** Saves any simulator steps that are due. Guarded by current status, so it is safe to race. */
async function advance(db: Db, order: Order, now = new Date()): Promise<Order> {
  const due = dueTransitions(order, now);
  if (!due.length) return order;
  return db.transaction(async (tx0) => {
    const tx = tx0 as unknown as Db;
    let current = order;
    for (const step of due) {
      const [updated] = await tx
        .update(orders)
        .set({ status: step.to, updatedAt: step.at })
        .where(and(eq(orders.id, order.id), eq(orders.status, step.from)))
        .returning();
      if (!updated) {
        const [fresh] = await tx.select().from(orders).where(eq(orders.id, order.id));
        return fresh!;
      }
      await tx.insert(orderEvents).values({ orderId: order.id, status: step.to, at: step.at }).onConflictDoNothing();
      current = updated;
    }
    return current;
  });
}

async function ownOrder(db: Db, user: User, id?: string): Promise<Order> {
  const mine = eq(orders.userId, user.id);
  const [order] = await db
    .select()
    .from(orders)
    .where(id ? and(mine, eq(orders.id, id)) : mine)
    .orderBy(desc(orders.placedAt))
    .limit(1);
  if (!order) throw new DomainError("NOT_FOUND", id ? `You have no order ${id}.` : "You have no orders yet.");
  return order;
}

/** Without an id, tracks the user's most recent order. */
export async function trackOrder(db: Db, user: User, id?: string): Promise<OrderView> {
  return orderView(db, await advance(db, await ownOrder(db, user, id)));
}

export async function cancelOrder(db: Db, user: User, id: string): Promise<OrderView> {
  const order = await advance(db, await ownOrder(db, user, id));
  const refuse = (status: Order["status"]) =>
    new DomainError(
      "NOT_CANCELLABLE",
      status === "CANCELLED"
        ? `Order ${id} is already cancelled.`
        : `Order ${id} is ${status.toLowerCase().replaceAll("_", " ")} and can no longer be cancelled.`,
      { status },
    );
  if (!isCancellable(order.status)) throw refuse(order.status);
  const now = new Date();
  const cancelled = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(orders)
      .set({ status: "CANCELLED", updatedAt: now })
      .where(and(eq(orders.id, id), eq(orders.userId, user.id), inArray(orders.status, ["PLACED", "ACCEPTED"])))
      .returning();
    if (row) await tx.insert(orderEvents).values({ orderId: id, status: "CANCELLED", at: now });
    return row;
  });
  if (!cancelled) throw refuse((await ownOrder(db, user, id)).status);
  return orderView(db, cancelled);
}

export async function listOrders(db: Db, user: User, limit = 20, offset = 0) {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(limit)
    .offset(offset);
  return Promise.all(rows.map(async (o) => orderView(db, await advance(db, o))));
}
