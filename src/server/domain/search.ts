import { and, count, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { dishes, orderItems, orders, restaurants, type Dish, type Restaurant, type User } from "../db/schema";
import { DomainError } from "./errors";
import { estimateEta, type Eta } from "./geo";
import { dinerSummary, findCart, safetyProfile } from "./profile";
import { blockReason, describeBlock, normalizeAllergens, pendingUntracked } from "./safety";
import { sanitizeDescription } from "./sanitize";

export interface SearchInput {
  query?: string;
  cuisine?: string;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  avoid_allergens?: string[];
  sort?: "relevance" | "rating" | "price" | "eta";
  limit?: number;
  offset?: number;
  dishes_per_restaurant?: number;
}

export function dishView(dish: Dish, eta: Eta | null, timesOrdered = 0) {
  return {
    dish_id: dish.id,
    name: dish.name,
    price: dish.price,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens ?? [],
    rating: dish.rating,
    prep_minutes: dish.prepMinutes,
    eta_minutes: eta?.totalMinutes ?? null,
    times_ordered: timesOrdered,
  };
}

export function restaurantView(r: Restaurant) {
  const { text, withheld } = sanitizeDescription(r.description);
  return {
    restaurant_id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: text,
    description_withheld: withheld,
    rating: r.rating,
    price_band: r.priceBand,
    open_hours: r.openHours,
    is_open: r.isOpen,
  };
}

const FILLER = new Set(
  ("a an the some any something anything nice good best tasty food foods dish dishes meal meals dinner lunch " +
    "breakfast snack order get me i want need please for from in of with and or to under below my our us " +
    "light restaurant restaurants place veg vegetarian nonveg jain kuch khana mangwao chahiye mujhe one two").split(" "),
);
const QUERY_SYNONYMS: Record<string, string> = {
  sweet: "dessert", mithai: "dessert", meetha: "dessert", shrimp: "prawn", jhinga: "prawn", anda: "egg",
  murgh: "chicken", murg: "chicken", chawal: "rice", indochinese: "chinese", biriyani: "biryani", briyani: "biryani",
};

function stem(word: string): string {
  const base = word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
  return QUERY_SYNONYMS[base] ?? base;
}

export function queryTokens(query: string): string[] {
  return words(query)
    .filter((w) => !FILLER.has(w))
    .map(stem);
}

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter(Boolean);

/** Food words that also appear in restaurant names: "Sweet Point" sells no dessert, "Biryani Express" sells rolls. */
const FOOD_IN_NAMES = new Set([...Object.keys(QUERY_SYNONYMS), ...Object.values(QUERY_SYNONYMS), "dosa", "chaat", "masala", "tadka", "spice", "grill", "tiffin"]);

/**
 * Share of query words found in the dish, its cuisine or its restaurant (0 to 1).
 * A food word in a restaurant's name counts only when the query gives the whole name.
 */
function relevance(tokens: string[], typed: Set<string>, dish: Dish, restaurant: Restaurant): number {
  if (!tokens.length) return 1;
  const food = new Set(words(`${dish.name} ${restaurant.cuisine}`).map(stem));
  const nameWords = words(restaurant.name);
  const wholeName = nameWords.filter((w) => !/^\d+$/.test(w)).every((w) => typed.has(w));
  const name = new Set(nameWords.filter((w) => wholeName || !FOOD_IN_NAMES.has(w)).map(stem));
  return tokens.filter((t) => food.has(t) || name.has(t)).length / tokens.length;
}

async function orderCounts(db: Db, userId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ dishId: orderItems.dishId, n: count() })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.userId, userId), ne(orders.status, "CANCELLED")))
    .groupBy(orderItems.dishId);
  return new Map(rows.map((r) => [r.dishId, r.n]));
}

interface Candidate {
  dish: Dish;
  restaurant: Restaurant;
  eta: Eta;
  score: number;
}

export async function searchRestaurants(db: Db, user: User, input: SearchInput) {
  const [inCity, cart, ordered] = await Promise.all([
    db.select().from(restaurants).where(eq(restaurants.city, user.city)),
    findCart(db, user.id),
    orderCounts(db, user.id),
  ]);
  const base = safetyProfile(user, cart);
  const extra = normalizeAllergens(input.avoid_allergens ?? []);
  const safety = {
    ...base,
    allergens: [...new Set([...base.allergens, ...extra.tracked])],
    untracked: [...new Set([...base.untracked, ...extra.untracked])],
  };

  const byId = new Map(inCity.map((r) => [r.id, r]));
  const allDishes = inCity.length
    ? await db.select().from(dishes).where(inArray(dishes.restaurantId, [...byId.keys()]))
    : [];

  const tokens = queryTokens(input.query ?? "").filter((t) => t !== "spicy" && t !== "teekha");
  const wantsSpicy = /\b(spicy|teekha|tikha)\b/i.test(input.query ?? "");
  const minSpice = input.min_spice ?? (wantsSpicy ? 3 : undefined);
  const typed = new Set(words(input.query ?? ""));
  const cuisine = input.cuisine?.trim().toLowerCase();

  const matching: Candidate[] = [];
  const closed = new Map<string, Restaurant>();
  for (const dish of allDishes) {
    const restaurant = byId.get(dish.restaurantId)!;
    const score = relevance(tokens, typed, dish, restaurant);
    if (score < 0.5) continue;
    if (cuisine && !restaurant.cuisine.toLowerCase().includes(stem(cuisine))) continue;
    if (!restaurant.isOpen) {
      if (score === 1) closed.set(restaurant.id, restaurant);
      continue;
    }
    matching.push({ dish, restaurant, score, eta: estimateEta(restaurant, user, [dish.prepMinutes]) });
  }

  // Exact matches first. Near matches are offered only when nothing on the menu matches at all,
  // so "prawn curry" for a shellfish allergy is explained instead of silently replaced.
  const exact = matching.filter((c) => c.score === 1);
  const pool = exact.length ? exact : matching;

  const excluded = { allergen: 0, diet: 0, price: 0, eta: 0, spice: 0, rating: 0 };
  const examples = new Map<string, string>();
  const kept: Candidate[] = [];
  for (const c of pool) {
    const reason = blockReason(safety, c.dish);
    if (reason) {
      excluded[reason.kind === "diet" ? "diet" : "allergen"] += 1;
      const name = c.dish.name.replace(/ \((Regular|Large|Combo|Special)\)$/, "");
      if (examples.size < 5) examples.set(name, `${name} ${describeBlock(reason)}`);
    } else if (input.veg_only && c.dish.vegType !== "veg") excluded.diet += 1;
    else if (input.max_price !== undefined && c.dish.price > input.max_price) excluded.price += 1;
    else if (input.max_eta_minutes !== undefined && c.eta.totalMinutes > input.max_eta_minutes) excluded.eta += 1;
    else if (minSpice !== undefined && c.dish.spiceLevel < minSpice) excluded.spice += 1;
    else if (input.max_spice !== undefined && c.dish.spiceLevel > input.max_spice) excluded.spice += 1;
    else if (input.min_rating !== undefined && c.restaurant.rating < input.min_rating) excluded.rating += 1;
    else kept.push(c);
  }

  const sort = input.sort ?? "relevance";
  const rank = (c: Candidate) => c.score * 10 + c.dish.rating + c.restaurant.rating / 2 + (ordered.get(c.dish.id) ? 1 : 0);
  const compare: Record<typeof sort, (a: Candidate, b: Candidate) => number> = {
    relevance: (a, b) => rank(b) - rank(a),
    rating: (a, b) => b.restaurant.rating - a.restaurant.rating || b.dish.rating - a.dish.rating,
    price: (a, b) => a.dish.price - b.dish.price,
    eta: (a, b) => a.eta.totalMinutes - b.eta.totalMinutes,
  };
  kept.sort((a, b) => compare[sort](a, b) || a.dish.id.localeCompare(b.dish.id));

  const groups = new Map<string, Candidate[]>();
  for (const c of kept) groups.set(c.restaurant.id, [...(groups.get(c.restaurant.id) ?? []), c]);

  const offset = input.offset ?? 0;
  const limit = input.limit ?? 5;
  const page = [...groups.values()].slice(offset, offset + limit).map((group) => {
    const { restaurant } = group[0]!;
    const fastest = group.reduce((a, b) => (b.eta.totalMinutes < a.eta.totalMinutes ? b : a));
    return {
      ...restaurantView(restaurant),
      eta_minutes: fastest.eta.totalMinutes,
      distance_km: fastest.eta.distanceKm,
      matching_dish_count: group.length,
      dishes: group
        .slice(0, input.dishes_per_restaurant ?? 3)
        .map((c) => dishView(c.dish, c.eta, ordered.get(c.dish.id))),
    };
  });

  const notes: string[] = [];
  if (tokens.length && !matching.length && !closed.size) {
    notes.push(`Nothing on any menu in ${user.city} matches "${input.query}".`);
  } else if (tokens.length && !exact.length && kept.length) {
    notes.push(`No exact match for "${input.query}" in ${user.city}. These are the closest options.`);
  }
  if (!kept.length && pool.length) {
    notes.push(
      examples.size
        ? `Matching dishes were left out for this user's safety: ${[...examples.values()].join("; ")}. Suggest something different.`
        : "Matching dishes exist, but none meet every filter. Loosen price, time, rating or spice only if the user agrees.",
    );
  }
  if (closed.size) {
    notes.push(`Closed right now: ${[...closed.values()].map((r) => r.name).join(", ")}.`);
  }
  const unverified = pendingUntracked(safety);
  if (unverified.length) {
    notes.push(`Menu data does not track ${unverified.join(", ")}, so no dish can be confirmed free of it.`);
  }

  return {
    user: dinerSummary(user, cart),
    total_restaurants: groups.size,
    next_offset: offset + limit < groups.size ? offset + limit : null,
    restaurants: page,
    excluded_counts: excluded,
    notes,
  };
}

export async function getMenu(db: Db, user: User, restaurantId: string) {
  const [[restaurant], menu, cart, ordered] = await Promise.all([
    db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1),
    db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(dishes.id),
    findCart(db, user.id),
    orderCounts(db, user.id),
  ]);
  if (!restaurant) throw new DomainError("NOT_FOUND", `There is no restaurant with id ${restaurantId}.`);

  const safety = safetyProfile(user, cart);
  const deliverable = restaurant.city === user.city;
  const safe: ReturnType<typeof dishView>[] = [];
  const excluded: { dish_id: string; name: string; reason: string }[] = [];
  for (const dish of menu) {
    const reason = blockReason(safety, dish);
    if (reason) excluded.push({ dish_id: dish.id, name: dish.name, reason: describeBlock(reason) });
    else {
      const eta = deliverable ? estimateEta(restaurant, user, [dish.prepMinutes]) : null;
      safe.push(dishView(dish, eta, ordered.get(dish.id)));
    }
  }

  const notes: string[] = [];
  if (!restaurant.isOpen) notes.push(`${restaurant.name} is closed and cannot take orders.`);
  if (!deliverable) notes.push(`${restaurant.name} is in ${restaurant.city} and does not deliver to ${user.city}.`);
  const unverified = pendingUntracked(safety);
  if (unverified.length) {
    notes.push(`Menu data does not track ${unverified.join(", ")}, so no dish can be confirmed free of it.`);
  }
  return {
    user: dinerSummary(user, cart),
    restaurant: { ...restaurantView(restaurant), delivers_to_user: deliverable },
    dishes: safe,
    excluded,
    notes,
  };
}

export async function getDish(db: Db, user: User, dishId: string) {
  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, dishId))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", `There is no dish with id ${dishId}.`);
  const reason = blockReason(safetyProfile(user, await findCart(db, user.id)), row.dish);
  const eta =
    row.restaurant.city === user.city ? estimateEta(row.restaurant, user, [row.dish.prepMinutes]) : null;
  return {
    ...dishView(row.dish, eta),
    restaurant: restaurantView(row.restaurant),
    allowed: reason === null,
    blocked_reason: reason ? describeBlock(reason) : null,
  };
}
