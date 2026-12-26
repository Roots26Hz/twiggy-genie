import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db/client";
import { carts, dishes, restaurants } from "../src/server/db/schema";
import { changeCart, viewCart } from "../src/server/domain/cart";
import { getMenu, searchRestaurants } from "../src/server/domain/search";
import { expectCode, makeUser, testDb } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

describe("search", () => {
  it("applies every filter together (sample intent 1)", async () => {
    const { user } = await makeUser(db, { diet: "veg", allergens: ["peanut"] });
    const result = await searchRestaurants(db, user, { max_price: 300, max_eta_minutes: 30, min_spice: 3, limit: 20, dishes_per_restaurant: 25 });
    const found = result.restaurants.flatMap((r) => r.dishes.map((d) => ({ ...d, open: r.is_open, city: r.city })));
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      expect(d).toMatchObject({ veg_type: "veg", open: true, city: "Bengaluru" });
      expect(d.allergens).not.toContain("peanut");
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
  });
  it("filters by cuisine and rating, and pages without repeats", async () => {
    const { user } = await makeUser(db, { city: "Pune" });
    const all = await searchRestaurants(db, user, { cuisine: "chinese", min_rating: 3.5, limit: 20 });
    expect(all.restaurants.every((r) => r.cuisine === "Chinese" && r.rating >= 3.5)).toBe(true);
    const first = await searchRestaurants(db, user, { limit: 3 });
    const second = await searchRestaurants(db, user, { limit: 3, offset: first.next_offset! });
    const ids = [...first.restaurants, ...second.restaurants].map((r) => r.restaurant_id);
    expect(new Set(ids).size).toBe(6);
  });
  it("explains a refusal instead of quietly returning something else (intent 3)", async () => {
    const { user } = await makeUser(db, { allergens: ["shellfish"], city: "Chennai" });
    const result = await searchRestaurants(db, user, { query: "prawn curry" });
    expect(result.restaurants).toEqual([]);
    expect(result.excluded_counts.allergen).toBeGreaterThan(0);
    expect(result.notes.join(" ")).toContain("Prawn Curry contains shellfish");
  });
  it("says when a dish does not exist in the city (intent 5)", async () => {
    const { user } = await makeUser(db, { diet: "veg", city: "Pune" });
    const result = await searchRestaurants(db, user, { query: "paneer biryani" });
    expect(result.notes.join(" ")).toContain("No exact match");
  });
  it("does not mistake a restaurant's name for the food it sells", async () => {
    const { user: delhi } = await makeUser(db, { city: "Delhi" });
    const biryani = await searchRestaurants(db, delhi, { query: "chicken biryani" });
    expect(biryani.notes[0]).toMatch(/^No exact match/);
    const { user: mumbai } = await makeUser(db, { city: "Mumbai" });
    const dessert = await searchRestaurants(db, mumbai, { query: "dessert" });
    expect(dessert.restaurants).toEqual([]);
    expect(dessert.notes[0]).toMatch(/^Nothing on any menu/);
  });

  it("finds a dish at a restaurant given by name", async () => {
    const { user: delhi } = await makeUser(db, { city: "Delhi" });
    const result = await searchRestaurants(db, delhi, { query: "jeera rice Tadka Express 33" });
    expect(result.restaurants.map((r) => r.name)).toEqual(["Tadka Express 33"]);
    expect(result.restaurants[0]!.dishes.every((d) => d.name.startsWith("Jeera Rice"))).toBe(true);
  });

  it("never lists closed restaurants, but names them when asked for", async () => {
    const { user } = await makeUser(db);
    const result = await searchRestaurants(db, user, { query: "Spice Junction 13" });
    expect(result.restaurants.map((r) => r.restaurant_id)).not.toContain("R013");
    expect(result.notes.join(" ")).toContain("Closed right now: Spice Junction 13");
  });
  it("treats an allergen named only in the search as a hard exclusion", async () => {
    const { user } = await makeUser(db);
    const result = await searchRestaurants(db, user, { avoid_allergens: ["milk"], limit: 20, dishes_per_restaurant: 25 });
    expect(result.restaurants.flatMap((r) => r.dishes).some((d) => d.allergens.includes("dairy"))).toBe(false);
  });
});

describe("menu", () => {
  it("returns all 25 dishes of R001 to a user with no restrictions", async () => {
    const { user } = await makeUser(db);
    const menu = await getMenu(db, user, "R001");
    expect(menu.dishes).toHaveLength(25);
    expect(menu.excluded).toEqual([]);
  });
  it("separates unsafe dishes and gives the reason", async () => {
    const { user } = await makeUser(db, { diet: "jain", allergens: ["peanut"] });
    const menu = await getMenu(db, user, "R001");
    expect(menu.dishes.every((d) => d.jain_friendly && !d.allergens.includes("peanut"))).toBe(true);
    expect(menu.dishes.length + menu.excluded.length).toBe(25);
    expect(menu.excluded.find((d) => d.dish_id === "D0010")?.reason).toBe("contains peanuts");
    expect(menu.excluded.find((d) => d.dish_id === "D0002")?.reason).toBe("does not fit a Jain diet");
  });
  it("rejects an unknown restaurant", async () => {
    const { user } = await makeUser(db);
    await expectCode(getMenu(db, user, "R999"), "NOT_FOUND");
  });
});

describe("cart", () => {
  it("adds, sets, removes and totals from database prices", async () => {
    const { user } = await makeUser(db);
    expect((await changeCart(db, user, { dish_id: "D0001" })).total).toBe(343);
    expect((await changeCart(db, user, { dish_id: "D0001", mode: "set", quantity: 2 })).total).toBe(686);
    expect((await changeCart(db, user, { dish_id: "D0005", quantity: 1 })).total).toBe(972);
    const cart = await changeCart(db, user, { dish_id: "D0001", mode: "set", quantity: 0 });
    expect(cart).toMatchObject({ total: 286, item_count: 1 });
    expect(await viewCart(db, user)).toEqual(cart);
  });
  it.each([0, -1, 1.5, 51, Number.NaN, Number.POSITIVE_INFINITY])("rejects quantity %s", async (quantity) => {
    const { user } = await makeUser(db);
    await expectCode(changeCart(db, user, { dish_id: "D0001", quantity }), "VALIDATION");
  });
  it("rejects adding past the per-dish limit in steps", async () => {
    const { user } = await makeUser(db);
    await changeCart(db, user, { dish_id: "D0001", quantity: 50 });
    await expectCode(changeCart(db, user, { dish_id: "D0001", quantity: 1 }), "VALIDATION");
  });
  it("blocks the user's allergens and diet", async () => {
    const { user } = await makeUser(db, { diet: "veg", allergens: ["peanut"] });
    await expectCode(changeCart(db, user, { dish_id: "D0010" }), "ALLERGEN_BLOCKED");
    await expectCode(changeCart(db, user, { dish_id: "D0002" }), "DIET_BLOCKED");
    expect((await viewCart(db, user)).items).toEqual([]);
  });
  it("remembers an allergy stated for this order, even when that call is refused", async () => {
    const { user } = await makeUser(db);
    await expectCode(changeCart(db, user, { dish_id: "D0010", avoid_allergens: ["groundnuts"] }), "ALLERGEN_BLOCKED");
    await expectCode(changeCart(db, user, { dish_id: "D0010" }), "ALLERGEN_BLOCKED");
    await expectCode(changeCart(db, user, { dish_id: "D0010", avoid_allergens: [] }), "ALLERGEN_BLOCKED");
  });
  it("does not claim safety for an allergen the data does not track", async () => {
    const { user } = await makeUser(db, { allergens: ["sesame"] });
    await expectCode(changeCart(db, user, { dish_id: "D0001" }), "ALLERGEN_UNVERIFIABLE");
    const cart = await changeCart(db, user, { dish_id: "D0001", accept_unverified_allergens: true });
    expect(cart.item_count).toBe(1);
  });
  it("accepting an unverifiable allergen never unlocks a known one", async () => {
    const { user } = await makeUser(db, { allergens: ["sesame", "peanut"] });
    await expectCode(changeCart(db, user, { dish_id: "D0010", accept_unverified_allergens: true }), "ALLERGEN_BLOCKED");
  });
  it("refuses closed restaurants and other cities", async () => {
    const { user } = await makeUser(db);
    await expectCode(changeCart(db, user, { dish_id: "D0301" }), "RESTAURANT_CLOSED");
    await expectCode(changeCart(db, user, { dish_id: "D0027" }), "OUT_OF_DELIVERY_AREA");
  });
  it("treats a stated limit as hard but still lets the user reduce the cart", async () => {
    const { user } = await makeUser(db);
    await expectCode(changeCart(db, user, { dish_id: "D0001", max_total: 300 }), "BUDGET_EXCEEDED");
    await changeCart(db, user, { dish_id: "D0005", max_total: 600, quantity: 2 });
    await expectCode(changeCart(db, user, { dish_id: "D0005" }), "BUDGET_EXCEEDED");
    expect((await changeCart(db, user, { dish_id: "D0005", mode: "set", quantity: 1, max_total: 100 })).total).toBe(286);
  });
  it("warns, but does not block, above the profile's usual budget", async () => {
    const { user } = await makeUser(db, { budget: 300 });
    const cart = await changeCart(db, user, { dish_id: "D0001" });
    expect(cart.budget).toEqual({ limit: 300, source: "profile", within: false });
    expect(cart.warnings[0]).toContain("over the user's usual budget");
  });
  it("keeps one restaurant per cart unless told to replace it", async () => {
    const { user } = await makeUser(db);
    await changeCart(db, user, { dish_id: "D0001" });
    await expectCode(changeCart(db, user, { dish_id: "D0606" }), "CART_HAS_OTHER_RESTAURANT");
    const cart = await changeCart(db, user, { dish_id: "D0606", replace_cart: true });
    expect(cart.items.map((i) => i.dish_id)).toEqual(["D0606"]);
  });
  it("keeps the old cart when a replacement dish is refused", async () => {
    const { user } = await makeUser(db);
    await changeCart(db, user, { dish_id: "D0001" });
    await expectCode(changeCart(db, user, { dish_id: "D0606", replace_cart: true, max_total: 100 }), "BUDGET_EXCEEDED");
    expect((await viewCart(db, user)).items.map((i) => i.dish_id)).toEqual(["D0001"]);
  });
  it("lets order-only limits lapse after six idle hours, but never the profile's", async () => {
    const { user } = await makeUser(db, { allergens: ["soy"] });
    await changeCart(db, user, { dish_id: "D0001", avoid_allergens: ["peanut"], max_total: 400 });
    await db.update(carts).set({ updatedAt: new Date(Date.now() - 7 * 3600_000) }).where(eq(carts.userId, user.id));
    const cart = await changeCart(db, user, { dish_id: "D0010" });
    expect(cart.avoiding).toEqual(["soy"]);
    expect(cart.total).toBe(571);
  });
});

it("treats missing allergen data as unsafe for an allergic user", async () => {
  const fresh = await testDb();
  await fresh.update(dishes).set({ allergens: null }).where(eq(dishes.id, "D0001"));
  const { user } = await makeUser(fresh, { allergens: ["soy"] });
  await expectCode(changeCart(fresh, user, { dish_id: "D0001" }), "ALLERGEN_BLOCKED");
  await fresh.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R001"));
  expect((await getMenu(fresh, user, "R001")).notes[0]).toContain("closed");
});
