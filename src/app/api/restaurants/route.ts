import { z } from "zod";
import { searchRestaurants } from "@/server/domain/search";
import { parseQuery, userRoute } from "@/server/http/api";

const num = z.coerce.number();
const querySchema = z.object({
  query: z.string().trim().max(120).optional(),
  cuisine: z.string().trim().max(40).optional(),
  veg_only: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  max_price: num.positive().optional(),
  min_rating: num.min(0).max(5).optional(),
  max_eta_minutes: num.positive().optional(),
  min_spice: num.int().min(0).max(5).optional(),
  max_spice: num.int().min(0).max(5).optional(),
  avoid_allergens: z.string().max(200).transform((v) => v.split(",")).optional(),
  sort: z.enum(["relevance", "rating", "price", "eta"]).optional(),
  limit: num.int().min(1).max(50).optional(),
  offset: num.int().min(0).optional(),
  dishes_per_restaurant: num.int().min(1).max(25).optional(),
});

export const GET = userRoute(({ db, user, request }) => searchRestaurants(db, user, parseQuery(request, querySchema)));
