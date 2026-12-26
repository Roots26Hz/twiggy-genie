import type { ToolOutput } from "./mcp-client";

/**
 * Free AI tiers may keep what they are sent, so contact details stay out of prompts.
 * This also keeps tool results short enough for small per-minute token limits.
 */
export function redactUserText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/\+?\d(?:[\s-]?\d){9,12}/g, "[phone]")
    .slice(0, 1000);
}

interface DishLike {
  dish_id: string;
  name: string;
  price: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
  rating: number;
  eta_minutes: number | null;
  times_ordered: number;
}

const dishLine = (d: DishLike) =>
  `${d.dish_id} ${d.name} ₹${d.price} ${d.veg_type} spice${d.spice_level} ${d.rating}★` +
  (d.eta_minutes ? ` ${d.eta_minutes}min` : "") +
  (d.allergens.length ? ` has:${d.allergens.join("+")}` : "") +
  (d.times_ordered ? ` ordered:${d.times_ordered}x` : "");

export function cartLine(cart: ToolOutput): string {
  if (!cart?.items?.length) return "Cart is empty.";
  const items = cart.items.map((i: ToolOutput) => `${i.quantity} x ${i.name} (${i.dish_id}, spice${i.spice_level}) ₹${i.line_total}`);
  return `Cart from ${cart.restaurant.name} (${cart.restaurant.restaurant_id}): ${items.join("; ")}. Total ₹${cart.total}, about ${cart.eta_minutes} min. ${cart.warnings.join(" ")}`.trim();
}

/** What the model sees for each tool result. The browser gets the full result. */
export function forModel(tool: string, output: ToolOutput): string {
  if (output?.error) return `ERROR ${output.error.code}: ${output.error.message}`;
  switch (tool) {
    case "search_restaurants": {
      const rows = output.restaurants.map(
        (r: ToolOutput) =>
          `${r.restaurant_id} ${r.name} (${r.cuisine}, ${r.rating}★, ${r.eta_minutes}min, ${r.matching_dish_count} matches)\n  ` +
          r.dishes.map(dishLine).join("\n  "),
      );
      return [rows.join("\n") || "No results. Nothing here can be suggested by name. Search again with other words or fewer filters first.", ...output.notes].join("\n");
    }
    case "get_menu":
      return [
        `${output.restaurant.restaurant_id} ${output.restaurant.name} (${output.restaurant.cuisine}, ${output.restaurant.rating}★)`,
        ...output.dishes.map(dishLine),
        output.excluded.length ? `Not suitable for this user: ${output.excluded.length} dishes.` : "",
        ...output.notes,
      ].filter(Boolean).join("\n");
    case "add_to_cart":
    case "view_cart":
      return cartLine(output);
    case "track_order":
    case "cancel_order":
      return `Order ${output.order_id} from ${output.restaurant.name}: ${output.status}. ₹${output.total}. ${output.can_cancel ? "Can" : "Cannot"} be cancelled.`;
    case "preview_order":
      return `Preview shown to the user. Total ₹${output.total}. Waiting for their yes.`;
    default:
      return "Done.";
  }
}
