import type { UIMessageStreamWriter } from "ai";
import type { GenieMessage } from "@/lib/genie";
import { randomUUID } from "node:crypto";
import type { McpSession, ToolOutput } from "./mcp-client";
import { cartLine } from "./redact";

export interface ShownDish {
  dish_id: string;
  name: string;
  price: number;
  restaurant: string;
}

/** Kept per conversation in the database. Enforced by code, not by the prompt. */
export interface AgentState {
  turn: number;
  avoid: string[];
  maxTotal: number | null;
  shown: ShownDish[];
  pending: { confirmationId: string; stage: 1 | 2; total: number; turn: number } | null;
}

export const initialState: AgentState = { turn: 0, avoid: [], maxTotal: null, shown: [], pending: null };

/** The model's tools. place_order is missing on purpose: only code may place an order. */
export const MODEL_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "track_order",
  "cancel_order",
] as const;

export interface TurnContext {
  mcp: McpSession;
  state: AgentState;
  /** The user's message this turn, used to check that they really asked to cancel. */
  userText: string;
  /** Set when this message states a new limit, so an older one from the model cannot win. */
  statedMaxTotal: number | null | undefined;
  writer: UIMessageStreamWriter<GenieMessage>;
  toolCalls: number;
  /** Models may call tools in parallel. Running them one by one keeps "add, then preview" in that order. */
  queue?: Promise<unknown>;
  /** Dishes the model has added this turn. */
  added?: Set<unknown>;
  /** Why the latest cart change failed. Cleared once the model has been told. */
  failedChange?: string;
  /** Every dish found by this turn's latest search. */
  found?: ShownDish[];
}

const SHOWN = 15;

/** Puts dishes in the order a reply named them, so "the first one" means the first one the user read. */
export function inMentionedOrder(dishes: ShownDish[], reply: string): ShownDish[] {
  const text = reply.toLowerCase();
  const at = (name: string) => {
    const i = text.indexOf(name.toLowerCase().replace(/ \(.*\)$| \d+$/, ""));
    return i < 0 ? Infinity : i;
  };
  const position = (d: ShownDish) => {
    const [dish, restaurant] = [at(d.name), at(d.restaurant)];
    if (restaurant < Infinity) return dish < Infinity ? Math.min(dish, restaurant) : restaurant + 0.5;
    return dish + text.length;
  };
  return dishes
    .map((d) => ({ d, p: position(d) }))
    .sort((a, b) => (a.p === b.p ? 0 : a.p - b.p))
    .map(({ d }) => d)
    .slice(0, SHOWN);
}

const refusal = (code: string, message: string) => ({ error: { code, message } });

/**
 * Attaches the limits the user has stated to a call, whoever is making it, so a
 * forgetful model cannot drop them. Returns the arguments that will really be sent.
 */
export function withUserLimits(ctx: TurnContext, name: string, input: Record<string, unknown>): Record<string, unknown> {
  const { state } = ctx;
  const args = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
  if (name !== "search_restaurants" && name !== "add_to_cart") return args;

  const words = Array.isArray(args.avoid_allergens) ? args.avoid_allergens.filter((a): a is string => typeof a === "string") : [];
  state.avoid = [...new Set([...state.avoid, ...words])];
  if (state.avoid.length) args.avoid_allergens = state.avoid;

  if (name === "search_restaurants") {
    if (state.maxTotal !== null) {
      args.max_price = Math.min(typeof args.max_price === "number" ? args.max_price : Infinity, state.maxTotal);
    }
    return args;
  }
  if (ctx.statedMaxTotal === undefined && args.max_total !== undefined) {
    state.maxTotal = typeof args.max_total === "number" ? args.max_total : null;
  }
  args.max_total = state.maxTotal;
  // Accepting an allergy risk needs the user's own words, not the model's judgement.
  if (args.accept_unverified_allergens && !/\b(yes|ok|okay|sure|fine|accept|risk|haan|chalega)\b/i.test(ctx.userText)) {
    delete args.accept_unverified_allergens;
  }
  return args;
}

async function execute(ctx: TurnContext, name: string, args: Record<string, unknown>): Promise<ToolOutput> {
  const { state } = ctx;
  if (name === "place_order") return refusal("USER_CONFIRMATION_REQUIRED", "Only the user's own yes can place an order.");
  if (name === "cancel_order" && !/\b(cancel|rad+ ?kar|band kar|don'?t want)\b/i.test(ctx.userText)) {
    return refusal("USER_CONFIRMATION_REQUIRED", "The user did not ask to cancel. Ask them first.");
  }
  ctx.toolCalls += 1;
  const output = await ctx.mcp.call(name, args);
  if (output.error) return output;
  if (name === "search_restaurants") {
    ctx.found = output.restaurants.flatMap((r: ToolOutput) =>
      r.dishes.map((d: ToolOutput) => ({ dish_id: d.dish_id, name: d.name, price: d.price, restaurant: r.name })),
    ) as ShownDish[];
    state.shown = ctx.found.slice(0, SHOWN);
  }
  if (name === "add_to_cart") state.pending = null;
  if (name === "preview_order") {
    state.pending = { confirmationId: output.confirmation_id, stage: 1, total: output.total, turn: state.turn };
  }
  return output;
}

/** Every call the model makes goes through here. */
export function guardedCall(ctx: TurnContext, name: string, input: Record<string, unknown>): Promise<ToolOutput> {
  const run = async () => {
    const args = withUserLimits(ctx, name, input);
    const adds = name === "add_to_cart" && args.mode !== "set";
    // Quantity says how many. The same dish added twice in one turn is a model repeating itself.
    if (adds && ctx.added?.has(args.dish_id)) return execute(ctx, "view_cart", {});
    // A bill after a failed change would show the wrong dishes. Models that call tools in parallel do not see the failure first.
    if (name === "preview_order" && ctx.failedChange) {
      const reason = ctx.failedChange;
      ctx.failedChange = undefined;
      return refusal("CART_CHANGE_FAILED", `${reason} ${cartLine(await ctx.mcp.call("view_cart"))} Correct the cart, then preview again.`);
    }
    const output = await execute(ctx, name, args);
    if (name === "add_to_cart" && args.mode === "set" && output.error) ctx.failedChange = `A cart change failed: ${output.error.message}`;
    if (adds && !output.error) (ctx.added ??= new Set()).add(args.dish_id);
    return output;
  };
  const result = (ctx.queue ?? Promise.resolve()).then(run, run);
  ctx.queue = result.catch(() => undefined);
  return result;
}

/** The same guarded call, made by code and shown in the same trace as the model's own. */
export async function tracedCall(ctx: TurnContext, name: string, input: Record<string, unknown> = {}): Promise<ToolOutput> {
  const args = withUserLimits(ctx, name, input);
  return trace(ctx, name, args, () => execute(ctx, name, args));
}

async function trace(ctx: TurnContext, toolName: string, input: Record<string, unknown>, run: () => Promise<ToolOutput>) {
  const toolCallId = `call_${randomUUID()}`;
  ctx.writer.write({ type: "tool-input-available", toolCallId, toolName, input, dynamic: true });
  const output = await run();
  ctx.writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
  return output;
}

/** The only caller of place_order. Reached solely from a clear yes to the latest preview. */
export async function placeConfirmedOrder(ctx: TurnContext, confirmationId: string): Promise<ToolOutput> {
  return trace(ctx, "place_order", { confirmation_id: confirmationId }, () => {
    ctx.toolCalls += 1;
    return ctx.mcp.call("place_order", { confirmation_id: confirmationId });
  });
}

export function say(ctx: TurnContext, text: string): void {
  const id = `text_${randomUUID()}`;
  ctx.writer.write({ type: "text-start", id });
  ctx.writer.write({ type: "text-delta", id, delta: text });
  ctx.writer.write({ type: "text-end", id });
}
