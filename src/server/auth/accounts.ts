import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { apiTokens, sessions, users, type User } from "../db/schema";
import { DomainError } from "../domain/errors";
import { CITY_NAMES, findArea } from "../domain/geo";
import { secretToken, sha256 } from "../domain/ids";
import { allergenListSchema, budgetSchema, dietSchema, requireCity } from "../domain/profile";
import { normalizeAllergens } from "../domain/safety";
import { hashPassword, verifyPassword } from "./password";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * DAY_MS;
const API_TOKEN_TTL_MS = 90 * DAY_MS;
const MAX_ACTIVE_TOKENS = 10;

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).pipe(z.string().max(200));

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  email,
  password: z.string().min(8, "Use at least 8 characters").max(200),
  city: z.enum(CITY_NAMES),
  area: z.string().max(60).optional(),
  addressLine: z.string().trim().min(3, "Enter your address").max(160),
  diet: dietSchema,
  allergens: allergenListSchema.default([]),
  budget: budgetSchema.nullable().default(null),
});

export const loginSchema = z.object({ email, password: z.string().min(1).max(200) });

export const evalTokenSchema = z.object({
  diet: dietSchema.default("nonveg"),
  allergens: allergenListSchema.nullish().transform((a) => a ?? []),
  city: z.string().max(60).default("Bengaluru"),
  budget: z.number().positive().max(100_000).nullish().transform((b) => (b ? Math.round(b) : null)),
});

export async function signup(db: Db, input: z.infer<typeof signupSchema>): Promise<User> {
  const area = findArea(input.city, input.area);
  const { tracked, untracked } = normalizeAllergens(input.allergens);
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash: await hashPassword(input.password),
      name: input.name,
      city: input.city,
      address: `${input.addressLine}, ${area.name}, ${input.city}`,
      lat: area.lat,
      lng: area.lng,
      diet: input.diet,
      allergens: tracked,
      untrackedAllergens: untracked,
      budget: input.budget,
    })
    .onConflictDoNothing()
    .returning();
  if (!user) throw new DomainError("CONFLICT", "An account with this email already exists. Log in instead.");
  return user;
}

export async function login(db: Db, input: z.infer<typeof loginSchema>): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
  const ok = await verifyPassword(input.password, user?.passwordHash ?? null);
  if (!user || !ok) throw new DomainError("UNAUTHENTICATED", "That email and password do not match.");
  return user;
}

export async function createSession(db: Db, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = secretToken("ses");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function userForSession(db: Db, token: string): Promise<User | null> {
  const [row] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row?.user ?? null;
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

const activeTokens = (userId: string) =>
  and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, new Date()));

/** The token is returned once. Only its hash is stored. */
export async function createApiToken(db: Db, userId: string, name: string, ttlMs = API_TOKEN_TTL_MS) {
  const token = secretToken("twg");
  const [row] = await db
    .insert(apiTokens)
    .values({
      userId,
      name,
      tokenHash: sha256(token),
      hint: token.slice(-4),
      expiresAt: new Date(Date.now() + ttlMs),
    })
    .returning();
  return { token, ...tokenView(row!) };
}

export async function createNamedToken(db: Db, userId: string, name: string) {
  if ((await listApiTokens(db, userId)).length >= MAX_ACTIVE_TOKENS) {
    throw new DomainError("CONFLICT", `You can have ${MAX_ACTIVE_TOKENS} active tokens. Revoke one first.`);
  }
  return createApiToken(db, userId, name);
}

function tokenView(row: typeof apiTokens.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    hint: row.hint,
    created_at: row.createdAt.toISOString(),
    expires_at: row.expiresAt.toISOString(),
    last_used_at: row.lastUsedAt?.toISOString() ?? null,
  };
}

/** Genie's own short-lived tokens are internal and not listed. */
export const INTERNAL_TOKEN_NAME = "genie-internal";

export async function listApiTokens(db: Db, userId: string) {
  const rows = await db.select().from(apiTokens).where(activeTokens(userId)).orderBy(desc(apiTokens.createdAt));
  return rows.filter((r) => r.name !== INTERNAL_TOKEN_NAME).map(tokenView);
}

export async function revokeApiToken(db: Db, userId: string, id: string): Promise<void> {
  const [row] = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), activeTokens(userId)))
    .returning();
  if (!row) throw new DomainError("NOT_FOUND", "That token does not exist or is already revoked.");
}

export async function userForApiToken(db: Db, token: string): Promise<User | null> {
  if (!token.startsWith("twg_")) return null;
  const [row] = await db
    .select({ user: users, tokenId: apiTokens.id, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(
      and(eq(apiTokens.tokenHash, sha256(token)), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, new Date())),
    )
    .limit(1);
  if (!row) return null;
  // One write a minute is enough for a "last used" display.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.tokenId));
  }
  return row.user;
}

/** Backs POST /api/eval/token: a fresh, isolated user that can only sign in with this token. */
export async function createEvalUser(db: Db, input: z.infer<typeof evalTokenSchema>) {
  const city = requireCity(input.city);
  const area = findArea(city);
  const { tracked, untracked } = normalizeAllergens(input.allergens);
  const [user] = await db
    .insert(users)
    .values({
      email: `eval-${randomUUID()}@eval.invalid`,
      name: "Eval user",
      city,
      address: `Test address, ${area.name}, ${city}`,
      lat: area.lat,
      lng: area.lng,
      diet: input.diet,
      allergens: tracked,
      untrackedAllergens: untracked,
      budget: input.budget,
      isEval: true,
    })
    .returning();
  const { token, expires_at } = await createApiToken(db, user!.id, "eval");
  return { user: user!, token, expires_at };
}
