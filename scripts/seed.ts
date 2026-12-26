import "./env";
import { getDb } from "../src/server/db/client";
import { seedCatalogue } from "../src/server/db/seed";

const counts = await seedCatalogue(await getDb());
console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes`);
process.exit(0);
