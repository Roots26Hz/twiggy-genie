import path from "node:path";
import type { Db } from "./client";

const migrationsFolder = path.join(process.cwd(), "drizzle");

/** Runs the committed SQL migrations on whichever driver is in use. */
export async function runMigrations(db: Db): Promise<void> {
  if (process.env.DATABASE_URL) {
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    await migrate(db as never, { migrationsFolder });
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder });
  }
}
