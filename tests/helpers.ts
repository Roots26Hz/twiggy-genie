import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { expect, inject } from "vitest";
import { createEvalUser, evalTokenSchema } from "../src/server/auth/accounts";
import type { Db } from "../src/server/db/client";
import * as schema from "../src/server/db/schema";
import type { DomainError, ErrorCode } from "../src/server/domain/errors";

export async function testDb(): Promise<Db> {
  const client = new PGlite({ loadDataDir: new Blob([readFileSync(inject("seededDb"))]) });
  await client.waitReady;
  return drizzle(client, { schema }) as unknown as Db;
}

export async function makeUser(db: Db, input: Record<string, unknown> = {}) {
  return createEvalUser(db, evalTokenSchema.parse({ diet: "nonveg", allergens: [], city: "Bengaluru", ...input }));
}

export async function expectCode(work: Promise<unknown>, code: ErrorCode): Promise<DomainError> {
  const error = await work.then(
    () => {
      throw new Error(`Expected ${code}, but it succeeded`);
    },
    (e: unknown) => e as DomainError,
  );
  expect(error.code, error.message).toBe(code);
  return error;
}
