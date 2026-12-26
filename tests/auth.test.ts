import { beforeAll, describe, expect, it } from "vitest";
import {
  createNamedToken, createSession, endSession, evalTokenSchema, listApiTokens, login, signup, signupSchema, userForApiToken, userForSession,
} from "../src/server/auth/accounts";
import type { Db } from "../src/server/db/client";
import { apiTokens, sessions, users } from "../src/server/db/schema";
import { publicProfile, updateProfile } from "../src/server/domain/profile";
import { takeSlot } from "../src/server/http/rate-limit";
import { expectCode, makeUser, testDb } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});
const form = (email: string) =>
  signupSchema.parse({
    name: "Asha", email, password: "correct horse", city: "Pune", area: "Kothrud", addressLine: "12 Lake Road",
    diet: "eggetarian", allergens: ["milk", "sesame"], budget: 500,
  });

describe("accounts", () => {
  it("signs up, logs in and stores no readable secret", async () => {
    const user = await signup(db, form("Asha@Example.com "));
    expect(publicProfile(user)).toMatchObject({
      email: "asha@example.com", address: "12 Lake Road, Kothrud, Pune", diet: "eggetarian",
      allergens: ["dairy", "sesame"], unverifiable_allergens: ["sesame"], budget: 500,
    });
    expect(publicProfile(user)).not.toHaveProperty("passwordHash");
    expect((await login(db, { email: "asha@example.com", password: "correct horse" })).id).toBe(user.id);

    const session = await createSession(db, user.id);
    const api = await createNamedToken(db, user.id, "Claude");
    const stored = JSON.stringify([await db.select().from(users), await db.select().from(sessions), await db.select().from(apiTokens)]);
    for (const secret of ["correct horse", session.token, api.token]) expect(stored).not.toContain(secret);
  });
  it("gives the same error for a wrong password and an unknown email", async () => {
    await signup(db, form("b@example.com"));
    const wrong = await expectCode(login(db, { email: "b@example.com", password: "nope nope" }), "UNAUTHENTICATED");
    const unknown = await expectCode(login(db, { email: "c@example.com", password: "nope nope" }), "UNAUTHENTICATED");
    expect(wrong.message).toBe(unknown.message);
  });
  it("refuses a duplicate email and a password login for eval users", async () => {
    await signup(db, form("d@example.com"));
    await expectCode(signup(db, form("D@example.com")), "CONFLICT");
    const { user } = await makeUser(db);
    await expectCode(login(db, { email: user.email, password: "" }), "UNAUTHENTICATED");
  });
  it("ends a session on logout and keeps session and API tokens separate", async () => {
    const { user, token } = await makeUser(db);
    const session = await createSession(db, user.id);
    expect((await userForSession(db, session.token))?.id).toBe(user.id);
    expect(await userForApiToken(db, session.token)).toBeNull();
    expect(await userForSession(db, token)).toBeNull();
    await endSession(db, session.token);
    expect(await userForSession(db, session.token)).toBeNull();
  });
  it("caps active tokens", async () => {
    const { user } = await makeUser(db);
    while ((await listApiTokens(db, user.id)).length < 10) await createNamedToken(db, user.id, "t");
    await expectCode(createNamedToken(db, user.id, "t"), "CONFLICT");
  });
  it("moves address and coordinates together", async () => {
    const { user } = await makeUser(db);
    const moved = await updateProfile(db, user, { city: "Delhi", area: "Hauz Khas", addressLine: "4 Park Lane" });
    expect(moved).toMatchObject({ city: "Delhi", address: "4 Park Lane, Hauz Khas, Delhi", lat: 28.5494 });
    await expectCode(updateProfile(db, user, { city: "Delhi" }), "VALIDATION");
  });
});

describe("eval token contract", () => {
  it("accepts the documented body and all four diets", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      const { user, token } = await makeUser(db, { diet, allergens: ["peanut"], city: "Mumbai", budget: 500 });
      expect(token).toMatch(/^twg_/);
      expect(user).toMatchObject({ diet, allergens: ["peanut"], city: "Mumbai", budget: 500 });
    }
  });
  it("creates a different user every time and rejects bad input", async () => {
    const [a, b] = await Promise.all([makeUser(db), makeUser(db)]);
    expect(a.user.id).not.toBe(b.user.id);
    expect(evalTokenSchema.safeParse({ diet: "keto" }).success).toBe(false);
    await expectCode(makeUser(db, { city: "Atlantis" }), "VALIDATION");
  });
});

it("rate limits by key", async () => {
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await takeSlot(db, "k", 3, 60_000));
  expect(results).toEqual([true, true, true, false]);
  expect(await takeSlot(db, "other", 3, 60_000)).toBe(true);
});
