import { queryTokens } from "../domain/search";
import type { ToolOutput } from "./mcp-client";
import { parseRequest, parseSetQuantity } from "./request";
import { say, tracedCall, type TurnContext } from "./toolbox";

/**
 * Rule-based Genie, used when every AI quota is exhausted. It understands fewer
 * phrasings, but it uses the same MCP tools and the same confirmation rules.
 */
export async function runBasicTurn(ctx: TurnContext, cart: ToolOutput): Promise<void> {
  const text = ctx.userText;
  const t = text.toLowerCase();
  const items: ToolOutput[] = cart.items ?? [];

  if (/\bcancel\b/.test(t) && /\border\b/.test(t)) {
    const latest = await tracedCall(ctx, "track_order");
    if (latest.error) return say(ctx, latest.error.message);
    const result = await tracedCall(ctx, "cancel_order", { order_id: latest.order_id });
    return say(ctx, result.error?.message ?? `Order ${result.order_id} is cancelled.`);
  }
  if (/\b(track|status|where('?s| is)|kahan|kidhar)\b/.test(t)) {
    const order = await tracedCall(ctx, "track_order");
    return say(ctx, order.error?.message ?? `Your order from ${order.restaurant.name} is ${order.status.toLowerCase().replaceAll("_", " ")}.`);
  }
  if (/\b(show|view|what'?s in|see)\b.*\bcart\b/.test(t)) {
    const now = await tracedCall(ctx, "view_cart");
    return say(ctx, now.items.length ? `Your cart comes to ₹${now.total}.` : "Your cart is empty. What are you in the mood for?");
  }

  const quantity = parseSetQuantity(text);
  const oneMore = /\b(one more|another one|ek aur)\b/.test(t);
  const remove = /\b(remove|delete|take out|hata|nikaal)\b/.test(t);
  const swap = /\b(swap|replace|instead of|change the|badal)\b/.test(t);
  if (quantity !== null || oneMore || remove || swap) {
    if (!items.length) return say(ctx, "Your cart is empty. Which dish would you like?");
    return editCart(ctx, items, { quantity, oneMore, remove, swap });
  }
  if (items.length && /\b(check ?out|preview|that'?s (all|it)|bas|order (it|this|now)|place (the|my|this) order)\b/.test(t)) {
    return preview(ctx);
  }

  const ordinal = /\b(first|1st|pehla|second|2nd|doosra|dusra|third|3rd|teesra)\b/.exec(t)?.[1];
  if (ordinal) {
    const index = /^(f|1|p)/.test(ordinal) ? 0 : /^(s|2|d)/.test(ordinal) ? 1 : 2;
    const pick = ctx.state.shown[index];
    if (pick) return addAndPreview(ctx, pick.dish_id, parseRequest(text).quantity ?? 1, items);
    if (!parseRequest(text).tokens.length) return say(ctx, "There is no such dish in my last answer. Which dish would you like?");
  }
  const id = /\bD\d{4}\b/i.exec(text)?.[0];
  if (id) return addAndPreview(ctx, id.toUpperCase(), parseRequest(text).quantity ?? 1, items);

  // "from Spice House 7": a named restaurant is matched exactly or not at all.
  const named = /\bfrom (?:the )?((?:[A-Z][\w']*\s?)+\d*)/.exec(text)?.[1]?.trim();
  if (named) return orderFromRestaurant(ctx, named, items);

  return search(ctx, items, cart.restaurant?.name);
}

async function orderFromRestaurant(ctx: TurnContext, name: string, items: ToolOutput[]) {
  const found = await tracedCall(ctx, "search_restaurants", { query: name });
  if (found.error) return say(ctx, found.error.message);
  const same = (value: string) => queryTokens(value).join(" ");
  const match = found.restaurants.find((r: ToolOutput) => same(r.name) === same(name));
  if (!match) {
    const closed = found.notes.find((n: string) => n.startsWith("Closed") && n.toLowerCase().includes(name.toLowerCase()));
    const reason = closed ? `${name} is closed right now.` : `I can't find a restaurant called ${name} in ${found.user.city}.`;
    return say(ctx, `${reason} ${found.restaurants.length ? "Did you mean one of these?" : "Which other place or dish would you like?"}`);
  }
  const quantity = parseRequest(ctx.userText).quantity ?? 1;
  const wanted = parseRequest(ctx.userText.replace(name, " ")).tokens.filter((w) => w !== "rated" && w !== "top");
  if (wanted.length) {
    const exact = await tracedCall(ctx, "search_restaurants", { query: `${wanted.join(" ")} ${name}` });
    if (exact.error) return say(ctx, exact.error.message);
    if (exact.notes.some((n: string) => n.startsWith("No exact match")) || !exact.restaurants.length) {
      return say(ctx, `${name} has no "${wanted.join(" ")}" that suits you. Would you like something else from there?`);
    }
    return addAndPreview(ctx, exact.restaurants[0].dishes[0].dish_id, quantity, items);
  }
  const dish = match.dishes[0];
  say(ctx, `Their best rated dish that suits you is ${dish.name}.`);
  return addAndPreview(ctx, dish.dish_id, quantity, items);
}

async function editCart(
  ctx: TurnContext,
  items: ToolOutput[],
  edit: { quantity: number | null; oneMore: boolean; remove: boolean; swap: boolean },
) {
  const words = queryTokens(ctx.userText);
  const named = items.filter((i) => queryTokens(i.name).some((w) => words.includes(w)));
  if ((edit.remove || edit.swap) && named.length !== 1 && items.length > 1) {
    return say(ctx, `Which one: ${items.map((i) => i.name).join(", ")}?`);
  }
  const target = named[0] ?? items.at(-1);
  if (edit.remove) {
    const cart = await tracedCall(ctx, "add_to_cart", { dish_id: target.dish_id, mode: "set", quantity: 0 });
    if (cart.error) return say(ctx, cart.error.message);
    return cart.items.length ? preview(ctx) : say(ctx, `Removed ${target.name}. Your cart is empty now. What would you like instead?`);
  }
  if (edit.swap) return swapItem(ctx, target);
  const cart = await tracedCall(ctx, "add_to_cart", {
    dish_id: target.dish_id,
    ...(edit.oneMore ? { quantity: 1 } : { mode: "set", quantity: edit.quantity }),
  });
  return cart.error ? say(ctx, cart.error.message) : preview(ctx);
}

async function swapItem(ctx: TurnContext, target: ToolOutput) {
  const current = await tracedCall(ctx, "view_cart");
  const menu = await tracedCall(ctx, "get_menu", { restaurant_id: current.restaurant.restaurant_id });
  if (menu.error) return say(ctx, menu.error.message);
  const milder = /\b(less spicy|milder|mild|kam)\b/i.test(ctx.userText);
  const base = (name: string) => name.replace(/ \(\w+\)$/, "");
  const option = menu.dishes
    .filter((d: ToolOutput) => base(d.name) !== base(target.name) && (!milder || d.spice_level < target.spice_level))
    .sort((a: ToolOutput, b: ToolOutput) => b.rating - a.rating)[0];
  if (!option) return say(ctx, `${current.restaurant.name} has nothing ${milder ? "milder" : "else"} that suits you. Shall I look at other restaurants?`);
  await tracedCall(ctx, "add_to_cart", { dish_id: target.dish_id, mode: "set", quantity: 0 });
  const swapped = await tracedCall(ctx, "add_to_cart", { dish_id: option.dish_id, quantity: target.quantity });
  if (swapped.error) {
    await tracedCall(ctx, "add_to_cart", { dish_id: target.dish_id, quantity: target.quantity });
    return say(ctx, `${swapped.error.message} I kept ${target.name}.`);
  }
  say(ctx, `Swapped ${target.name} for ${option.name}.`);
  return preview(ctx);
}

async function search(ctx: TurnContext, items: ToolOutput[], cartRestaurant?: string) {
  const r = parseRequest(ctx.userText);
  const usual = /\b(usual|same as last|last time|phir se|again)\b/i.test(ctx.userText);
  const filters = {
    max_eta_minutes: r.maxEta,
    min_spice: r.minSpice,
    max_spice: r.maxSpice,
    min_rating: r.minRating,
    ...(r.vegOnly ? { veg_only: true } : {}),
  };
  const described = r.tokens.length || r.maxTotal || r.maxEta || r.minSpice || r.maxSpice || r.minRating || r.avoid.length || /\b(jain|dinner|lunch|breakfast|light)\b/i.test(ctx.userText);
  if (!described && !usual) {
    return say(ctx, "Happy to help. What are you in the mood for: a particular dish, a cuisine, or something under a certain price?");
  }
  const query = r.tokens.join(" ");
  const isInexact = (o: ToolOutput) => o.notes.some((n: string) => n.startsWith("No exact match"));
  let found: ToolOutput | null = null;
  if (query && cartRestaurant) {
    // A cart holds one restaurant, so look there first.
    const here = await tracedCall(ctx, "search_restaurants", { query: `${query} ${cartRestaurant}`, ...filters });
    if (!here.error && here.restaurants.length && !isInexact(here)) found = here;
  }
  found ??= await tracedCall(ctx, "search_restaurants", { ...(query ? { query } : {}), ...filters });
  if (found.error) return say(ctx, found.error.message);

  if (usual) {
    const past = found.restaurants.flatMap((x: ToolOutput) => x.dishes).filter((d: ToolOutput) => d.times_ordered > 0);
    if (!past.length) return say(ctx, "I don't see past orders to repeat yet. What would you like today?");
    return addAndPreview(ctx, past.sort((a: ToolOutput, b: ToolOutput) => b.times_ordered - a.times_ordered)[0].dish_id, 1, items);
  }
  if (!found.restaurants.length) {
    const why = found.notes[0] ?? "I couldn't find a match.";
    if (!query) return say(ctx, `${why} Want me to relax one of those limits?`);
    const other = await tracedCall(ctx, "search_restaurants", filters);
    return say(ctx, other.restaurants?.length ? `${why} Here are some dishes that do suit you.` : `${why} Would you like to try another dish or a higher price?`);
  }
  const inexact = isInexact(found);
  if (r.wantsOrder && !inexact) {
    const dish = found.restaurants[0].dishes[0];
    say(ctx, `${dish.name} from ${found.restaurants[0].name} fits best.`);
    return addAndPreview(ctx, dish.dish_id, r.quantity ?? 1, items);
  }
  return say(ctx, inexact ? found.notes.find((n: string) => n.startsWith("No exact match")) : "Here's what fits. Tell me which one to add.");
}

async function addAndPreview(ctx: TurnContext, dishId: string, quantity: number, items: ToolOutput[]) {
  const cart = await tracedCall(ctx, "add_to_cart", { dish_id: dishId, quantity });
  if (cart.error?.code === "CART_HAS_OTHER_RESTAURANT") {
    return say(ctx, `Your cart already has ${items.map((i) => i.name).join(", ")} from ${cart.error.current_restaurant}. Clear the cart first if you want to switch restaurants.`);
  }
  if (cart.error) return say(ctx, cart.error.message);
  return preview(ctx);
}

async function preview(ctx: TurnContext) {
  const result = await tracedCall(ctx, "preview_order");
  if (result.error) say(ctx, result.error.message);
}
