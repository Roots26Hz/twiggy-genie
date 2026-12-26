import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { dishes, restaurants } from "../db/schema";
import { ALLERGENS } from "./safety";

const baseName = sql<string>`regexp_replace(${dishes.name}, ' \\(.*$', '')`;

async function load() {
  const db = await getDb();
  const [[counts], cities, allergens, prices, [sample]] = await Promise.all([
    db.select({ dishes: sql<number>`count(*)::int` }).from(dishes),
    db.selectDistinct({ city: restaurants.city }).from(restaurants),
    Promise.all(
      ALLERGENS.map(async (allergen) => {
        const rows = await db
          .select({ name: baseName, n: sql<number>`count(*)::int` })
          .from(dishes)
          .where(sql`${allergen} = any(${dishes.allergens})`)
          .groupBy(baseName)
          .orderBy(sql`2 desc, 1`);
        return { allergen, hidden: rows.reduce((sum, r) => sum + r.n, 0), examples: rows.slice(0, 3).map((r) => r.name) };
      }),
    ),
    db
      .select({ name: baseName, from: sql<number>`min(${dishes.price})::int`, places: sql<number>`count(distinct ${dishes.restaurantId})::int` })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(restaurants.isOpen, true))
      .groupBy(baseName),
    db
      .select({ restaurant: restaurants.name, id: dishes.id, name: dishes.name, price: dishes.price })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(and(eq(dishes.id, "D0001"), inArray(restaurants.id, ["R001"]))),
  ]);
  return { dishCount: counts!.dishes, cities: cities.map((c) => c.city).sort(), allergens: allergens.sort((a, b) => b.hidden - a.hidden), prices, sample: sample! };
}

let cached: ReturnType<typeof load> | undefined;

/** Facts for the landing page, read from the catalogue once per process. */
export function showcase() {
  cached ??= load().catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  return cached;
}
