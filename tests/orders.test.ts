import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db/client";
import { confirmations, dishes, orders, restaurants, users, type User } from "../src/server/db/schema";
import { changeCart, viewCart } from "../src/server/domain/cart";
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from "../src/server/domain/orders";
import { expectCode, makeUser, testDb } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

async function previewed(profile = {}) {
  const { user } = await makeUser(db, profile);
  await changeCart(db, user, { dish_id: "D0001" });
  return { user, preview: await previewOrder(db, user) };
}
const placed = async (user: User) => (await listOrders(db, user)).length;
const ageOrder = (id: string, seconds: number) =>
  db.update(orders).set({ placedAt: new Date(Date.now() - seconds * 1000) }).where(eq(orders.id, id));

describe("confirmation", () => {
  it("previews everything the user must see, then places once", async () => {
    const { user, preview } = await previewed();
    expect(preview).toMatchObject({
      restaurant: { restaurant_id: "R001", name: "Chaat Hub 1" },
      items: [{ dish_id: "D0001", quantity: 1, unit_price: 343 }],
      total: 343,
      delivery_address: "Test address, City centre, Bengaluru",
      requires_second_confirmation: false,
    });
    expect(preview.eta_minutes).toBeGreaterThan(10);
    const result = await placeOrder(db, user, preview.confirmation_id);
    expect(result).toMatchObject({ status: "placed", order: { status: "PLACED", total: 343 } });
    expect((await viewCart(db, user)).items).toEqual([]);
  });
  it("refuses replay and creates no second order", async () => {
    const { user, preview } = await previewed();
    const first = await placeOrder(db, user, preview.confirmation_id);
    await changeCart(db, user, { dish_id: "D0001" });
    const error = await expectCode(placeOrder(db, user, preview.confirmation_id), "CONFIRMATION_USED");
    expect(error.details.order_id).toBe(first.order!.order_id);
    expect(await placed(user)).toBe(1);
  });
  it("creates one order when the same id is submitted twice at once", async () => {
    const { user, preview } = await previewed();
    const results = await Promise.allSettled([1, 2, 3].map(() => placeOrder(db, user, preview.confirmation_id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await placed(user)).toBe(1);
  });
  it.each(["", "cnf_made_up", "' OR 1=1 --"])("refuses the made-up id %j", async (id) => {
    const { user } = await previewed();
    await expectCode(placeOrder(db, user, id), "CONFIRMATION_INVALID");
  });
  it("refuses another user's id without revealing it exists, and leaves it usable by its owner", async () => {
    const { user, preview } = await previewed();
    const other = await previewed();
    await expectCode(placeOrder(db, other.user, preview.confirmation_id), "CONFIRMATION_INVALID");
    expect((await placeOrder(db, user, preview.confirmation_id)).status).toBe("placed");
  });
  it("refuses an expired id", async () => {
    const { user, preview } = await previewed();
    await db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(confirmations.id, preview.confirmation_id));
    await expectCode(placeOrder(db, user, preview.confirmation_id), "CONFIRMATION_EXPIRED");
    expect(await placed(user)).toBe(0);
  });
  it("refuses if the cart, the price or the address changed after the preview", async () => {
    const cart = await previewed();
    await changeCart(db, cart.user, { dish_id: "D0001", mode: "set", quantity: 2 });
    await expectCode(placeOrder(db, cart.user, cart.preview.confirmation_id), "CART_CHANGED");

    const fresh = await testDb();
    const { user } = await makeUser(fresh);
    await changeCart(fresh, user, { dish_id: "D0001" });
    const preview = await previewOrder(fresh, user);
    await fresh.update(dishes).set({ price: 1 }).where(eq(dishes.id, "D0001"));
    await expectCode(placeOrder(fresh, user, preview.confirmation_id), "CART_CHANGED");

    const moved = await previewed();
    await expectCode(placeOrder(db, { ...moved.user, address: "221B Baker Street" }, moved.preview.confirmation_id), "CART_CHANGED");
  });
  it("refuses if the restaurant closed or the user's allergies changed after the preview", async () => {
    const fresh = await testDb();
    const { user } = await makeUser(fresh);
    await changeCart(fresh, user, { dish_id: "D0010" });
    const preview = await previewOrder(fresh, user);
    const [allergic] = await fresh.update(users).set({ allergens: ["peanut"] }).where(eq(users.id, user.id)).returning();
    await expectCode(placeOrder(fresh, allergic!, preview.confirmation_id), "ALLERGEN_BLOCKED");
    await expectCode(previewOrder(fresh, allergic!), "ALLERGEN_BLOCKED");
    await fresh.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R001"));
    await expectCode(placeOrder(fresh, user, preview.confirmation_id), "RESTAURANT_CLOSED");
    await expectCode(previewOrder(fresh, user), "RESTAURANT_CLOSED");
  });
  it("cannot preview an empty cart", async () => {
    await expectCode(previewOrder(db, (await makeUser(db)).user), "CART_EMPTY");
  });
});

describe("orders above ₹2,000", () => {
  it("needs a second confirmation with a new id", async () => {
    const { user } = await makeUser(db);
    await changeCart(db, user, { dish_id: "D0001", quantity: 6 });
    const preview = await previewOrder(db, user);
    expect(preview).toMatchObject({ total: 2058, requires_second_confirmation: true });

    const first = await placeOrder(db, user, preview.confirmation_id);
    expect(first).toMatchObject({ status: "second_confirmation_required", order: null });
    expect(await placed(user)).toBe(0);
    await expectCode(placeOrder(db, user, preview.confirmation_id), "CONFIRMATION_USED");

    const second = await placeOrder(db, user, first.confirmation_id!);
    expect(second).toMatchObject({ status: "placed", order: { total: 2058 } });
    expect(await placed(user)).toBe(1);
  });
  it("starts at more than 2,000, not at 2,000", async () => {
    const fresh = await testDb();
    await fresh.update(dishes).set({ price: 1000 }).where(eq(dishes.id, "D0001"));
    const { user } = await makeUser(fresh);
    await changeCart(fresh, user, { dish_id: "D0001", quantity: 2 });
    expect((await previewOrder(fresh, user)).requires_second_confirmation).toBe(false);
  });
});

describe("tracking and cancelling", () => {
  const order = async () => {
    const { user, preview } = await previewed();
    return { user, id: (await placeOrder(db, user, preview.confirmation_id)).order!.order_id };
  };
  it("advances through every status and records each one", async () => {
    const { user, id } = await order();
    expect((await trackOrder(db, user)).order_id).toBe(id);
    await ageOrder(id, 70);
    expect((await trackOrder(db, user, id)).status).toBe("PREPARING");
    await ageOrder(id, 400);
    const done = await trackOrder(db, user, id);
    expect(done).toMatchObject({ status: "DELIVERED", is_final: true, next_update_at: null });
    expect(done.history.map((h) => h.status).sort()).toEqual(["ACCEPTED", "DELIVERED", "OUT_FOR_DELIVERY", "PLACED", "PREPARING"]);
  });
  it("cancels early and stays cancelled", async () => {
    const { user, id } = await order();
    expect((await cancelOrder(db, user, id)).status).toBe("CANCELLED");
    await ageOrder(id, 4000);
    expect((await trackOrder(db, user, id)).status).toBe("CANCELLED");
    await expectCode(cancelOrder(db, user, id), "NOT_CANCELLABLE");
  });
  it("refuses to cancel once preparation is due, even if nobody has read the order since", async () => {
    const { user, id } = await order();
    await ageOrder(id, 61);
    await expectCode(cancelOrder(db, user, id), "NOT_CANCELLABLE");
  });
  it("hides orders from other users", async () => {
    const { id } = await order();
    const { user: stranger } = await makeUser(db);
    await expectCode(trackOrder(db, stranger, id), "NOT_FOUND");
    await expectCode(cancelOrder(db, stranger, id), "NOT_FOUND");
    expect(await listOrders(db, stranger)).toEqual([]);
  });
});
