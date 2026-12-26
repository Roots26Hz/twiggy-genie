import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { TestProject } from "vitest/node";
import type { Db } from "../src/server/db/client";
import * as schema from "../src/server/db/schema";
import { seedCatalogue } from "../src/server/db/seed";

/** Migrates and seeds once, then hands every test file its own copy of the result. */
export default async function setup(project: TestProject) {
  const dir = mkdtempSync(path.join(tmpdir(), "twiggy-test-"));
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedCatalogue(db as unknown as Db);
  const dump = await client.dumpDataDir("none");
  const file = path.join(dir, "seeded.tar");
  writeFileSync(file, Buffer.from(await dump.arrayBuffer()));
  await client.close();
  project.provide("seededDb", file);
  return () => rmSync(dir, { recursive: true, force: true });
}

declare module "vitest" {
  export interface ProvidedContext {
    seededDb: string;
  }
}
