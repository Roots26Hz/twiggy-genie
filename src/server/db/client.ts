import { mkdirSync } from "node:fs";
import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import ws from "ws";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const LOCAL_DIR = ".data/pglite";

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    if (typeof WebSocket === "undefined") neonConfig.webSocketConstructor = ws;
    const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 });
    // An idle socket dropped by Neon must not crash the process.
    pool.on("error", (error: Error) => console.error("[db] idle connection error", error.message));
    return drizzleNeon(pool, { schema }) as unknown as Db;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL is required in production");
  }
  // Local development without a database server: Postgres in-process, stored in .data/.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  mkdirSync(LOCAL_DIR, { recursive: true });
  return drizzle(new PGlite(LOCAL_DIR), { schema }) as unknown as Db;
}

const globalForDb = globalThis as unknown as { twiggyDb?: Promise<Db> };

/** Shared per process; also survives dev hot reloads. */
export function getDb(): Promise<Db> {
  globalForDb.twiggyDb ??= connect().catch((error) => {
    globalForDb.twiggyDb = undefined;
    throw error;
  });
  return globalForDb.twiggyDb;
}
