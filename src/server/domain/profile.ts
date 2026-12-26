import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { carts, users, type Cart, type User } from "../db/schema";
import { DomainError } from "./errors";
import { CITY_NAMES, findArea, parseCity } from "./geo";
import { normalizeAllergens, type SafetyProfile } from "./safety";

export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const budgetSchema = z.number().int().min(50).max(100_000);
export const allergenListSchema = z.array(z.string().trim().max(40)).max(20);

export const profileUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().regex(/^\+?[\d\s-]{7,16}$/, "Enter a valid phone number").nullable(),
    city: z.enum(CITY_NAMES),
    area: z.string().max(60),
    addressLine: z.string().trim().min(3).max(160),
    diet: dietSchema,
    allergens: allergenListSchema,
    budget: budgetSchema.nullable(),
  })
  .partial()
  .strict();

export function requireCity(input: string) {
  const city = parseCity(input);
  if (!city) {
    throw new DomainError("VALIDATION", `We deliver in ${CITY_NAMES.join(", ")}.`, { field: "city" });
  }
  return city;
}

export function publicProfile(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    city: user.city,
    address: user.address,
    diet: user.diet,
    allergens: [...user.allergens, ...user.untrackedAllergens],
    unverifiable_allergens: user.untrackedAllergens,
    budget: user.budget,
  };
}

export async function updateProfile(
  db: Db,
  user: User,
  input: z.infer<typeof profileUpdateSchema>,
): Promise<User> {
  const patch: Partial<typeof users.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.diet !== undefined) patch.diet = input.diet;
  if (input.budget !== undefined) patch.budget = input.budget;
  if (input.allergens !== undefined) {
    const { tracked, untracked } = normalizeAllergens(input.allergens);
    patch.allergens = tracked;
    patch.untrackedAllergens = untracked;
  }
  // The address and its coordinates always move together, or ETAs would be wrong.
  if (input.city !== undefined || input.area !== undefined || input.addressLine !== undefined) {
    if (!input.city || !input.addressLine) {
      throw new DomainError("VALIDATION", "City and address must be updated together.");
    }
    const area = findArea(input.city, input.area);
    patch.city = input.city;
    patch.address = `${input.addressLine}, ${area.name}, ${input.city}`;
    patch.lat = area.lat;
    patch.lng = area.lng;
  }
  if (Object.keys(patch).length === 0) return user;
  const [updated] = await db.update(users).set(patch).where(eq(users.id, user.id)).returning();
  return updated!;
}

/** Limits stated for one order lapse if the cart is left alone this long. */
const ORDER_CONSTRAINT_TTL_MS = 6 * 60 * 60 * 1000;

export function constraintsAreStale(cart: Pick<Cart, "updatedAt">, now = new Date()): boolean {
  return now.getTime() - cart.updatedAt.getTime() > ORDER_CONSTRAINT_TTL_MS;
}

/** The spending cap stated for this order, if it still applies. */
export function activeMaxTotal(cart: Cart | null): number | null {
  return cart && !constraintsAreStale(cart) ? cart.maxTotal : null;
}

/** What an assistant needs to know about the user. Contains no contact details. */
export function dinerSummary(user: User, cart: Cart | null) {
  const safety = safetyProfile(user, cart);
  return {
    diet: user.diet,
    avoiding: [...safety.allergens, ...safety.untracked],
    budget: activeMaxTotal(cart) ?? user.budget,
    city: user.city,
  };
}

/** Profile limits plus anything stated for this order. Order-level limits only ever tighten. */
export function safetyProfile(user: User, cart?: Cart | null): SafetyProfile {
  const active = cart && !constraintsAreStale(cart) ? cart : null;
  return {
    diet: user.diet,
    allergens: [...new Set([...user.allergens, ...(active?.avoidAllergens ?? [])])],
    untracked: [...new Set([...user.untrackedAllergens, ...(active?.untrackedAllergens ?? [])])],
    acceptedUntracked: active?.acceptedUntracked ?? [],
  };
}

export async function findCart(db: Db, userId: string): Promise<Cart | null> {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  return cart ?? null;
}
