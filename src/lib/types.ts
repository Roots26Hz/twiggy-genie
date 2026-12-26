import type { z } from "zod";
import type {
  cartOutput,
  menuOutput,
  orderOutput,
  placeOrderOutput,
  previewOutput,
  searchOutput,
} from "@/server/mcp/schemas";

export type Cart = z.infer<typeof cartOutput>;
export type Menu = z.infer<typeof menuOutput>;
export type Order = z.infer<typeof orderOutput>;
export type OrderStatus = Order["status"];
export type PlaceResult = z.infer<typeof placeOrderOutput>;
export type Preview = z.infer<typeof previewOutput>;
export type SearchResult = z.infer<typeof searchOutput>;
export type RestaurantResult = SearchResult["restaurants"][number];
export type DishView = RestaurantResult["dishes"][number];
