import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { rateLimits } from "../db/schema";
import { DomainError } from "../domain/errors";

/** Fixed-window counter in Postgres, so limits hold across serverless instances. */
export async function takeSlot(db: Db, key: string, limit: number, windowMs: number): Promise<boolean> {
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning();
  return row!.count <= limit;
}

export async function enforceLimit(db: Db, key: string, limit: number, windowMs: number): Promise<void> {
  if (!(await takeSlot(db, key, limit, windowMs))) {
    throw new DomainError("RATE_LIMITED", "Too many requests. Wait a moment and try again.");
  }
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
