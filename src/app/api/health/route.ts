import { count } from "drizzle-orm";
import { restaurants } from "@/server/db/schema";
import { publicRoute } from "@/server/http/api";

export const GET = publicRoute(async ({ db }) => {
  const [row] = await db.select({ n: count() }).from(restaurants);
  return { ok: row!.n > 0, restaurants: row!.n };
});
