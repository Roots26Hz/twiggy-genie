import "./env";
import { getDb } from "../src/server/db/client";
import { runMigrations } from "../src/server/db/migrate";

await runMigrations(await getDb());
console.log("Migrations applied");
process.exit(0);
