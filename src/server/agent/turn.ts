import {
  dynamicTool,
  isStepCount,
  jsonSchema,
  streamText,
  toUIMessageStream,
  type JSONSchema7,
  type ModelMessage,
  type ToolSet,
  type UIMessageStreamWriter,
} from "ai";
import type { GenieMessage } from "@/lib/genie";
import type { Db } from "../db/client";
import { llmUsage, type User } from "../db/schema";
import { dinerSummary } from "../domain/profile";
import { HIGH_VALUE_THRESHOLD } from "../domain/orders";
import { extractAllergensFromText } from "../domain/safety";
import { DAY, takeSlot } from "../http/rate-limit";
import { runBasicTurn } from "./basic";
import { classifyConsent } from "./consent";
import type { McpSession, ToolOutput } from "./mcp-client";
import { SYSTEM_PROMPT, turnContext } from "./prompt";
import { configuredCandidates, fallbackModel, type Attempt, type Candidate } from "./providers";
import { forModel } from "./redact";
import { extractMaxTotal, isHinglish } from "./request";
import { guardedCall, inMentionedOrder, MODEL_TOOLS, placeConfirmedOrder, say, tracedCall, withUserLimits, type AgentState, type TurnContext } from "./toolbox";

const MAX_STEPS = 8;
const READ_ONLY = new Set(["search_restaurants", "get_menu", "view_cart", "track_order"]);
const PER_USER_DAILY_TURNS = 120;

export interface TurnInput {
  db: Db;
  user: User;
  mcp: McpSession;
  state: AgentState;
  history: ModelMessage[];
  text: string;
  /** A button press that needs no interpretation. */
  action?: "preview";
  writer: UIMessageStreamWriter<GenieMessage>;
  signal?: AbortSignal;
  /** Tests pass their own. Left out, the configured free tiers are used. */
  candidates?: Candidate[];
}

export async function runTurn(input: TurnInput): Promise<void> {
  const { state, text, writer } = input;
  state.turn += 1;
  const statedMaxTotal = extractMaxTotal(text);
  if (statedMaxTotal !== undefined) state.maxTotal = statedMaxTotal;
  state.avoid = [...new Set([...state.avoid, ...extractAllergensFromText(text)])];
  const ctx: TurnContext = { mcp: input.mcp, state, userText: text, statedMaxTotal, writer, toolCalls: 0 };

  if (input.action === "preview") {
    state.pending = null;
    const preview = await tracedCall(ctx, "preview_order");
    if (preview.error) say(ctx, preview.error.message);
    else askForConfirmation(ctx, 1);
    return;
  }
  if (await handleConfirmation(ctx)) return;
  if (!input.history.length && classifyConsent(text) === "yes") {
    say(ctx, isHinglish(text) ? "Abhi confirm karne ko kuch nahi hai. Kya khaana hai?" : "There is nothing to confirm yet. What would you like to eat?");
    return;
  }

  const cart = await ctx.mcp.call("view_cart");
  const candidates = input.candidates ?? configuredCandidates();
  const useModel = candidates.length > 0 && (await withinDailyLimits(input));
  // A provider can drop out mid-reply. If nothing was said or changed, one more try is safe.
  const answered = useModel && ((await runModelTurn(input, ctx, cart, candidates)) || (await runModelTurn(input, ctx, cart, candidates)));
  if (!answered) {
    writer.write({ type: "data-engine", data: { mode: "basic" } });
    await runBasicTurn(ctx, cart);
  }
  if (state.pending?.turn === state.turn) askForConfirmation(ctx, state.pending.stage);
}

/** Handles the reply to a preview entirely in code. Returns false if it is not a reply to one. */
async function handleConfirmation(ctx: TurnContext): Promise<boolean> {
  const { state } = ctx;
  const pending = state.pending;
  // Only the message right after the preview counts as an answer to it.
  if (!pending || pending.turn !== state.turn - 1) {
    state.pending = null;
    return false;
  }
  const hinglish = isHinglish(ctx.userText);
  switch (classifyConsent(ctx.userText)) {
    case "yes": {
      state.pending = null;
      const result = await placeConfirmedOrder(ctx, pending.confirmationId);
      if (result.error) {
        const expired = ["CONFIRMATION_EXPIRED", "CART_CHANGED"].includes(result.error.code);
        if (!expired) say(ctx, `I couldn't place it. ${result.error.message}`);
        else {
          say(ctx, "That preview is out of date, so nothing was ordered. Here is the current one.");
          const fresh = await tracedCall(ctx, "preview_order");
          if (fresh.error) say(ctx, fresh.error.message);
          else askForConfirmation(ctx, 1);
        }
        return true;
      }
      if (result.status === "second_confirmation_required") {
        state.pending = { confirmationId: result.confirmation_id, stage: 2, total: pending.total, turn: state.turn };
        askForConfirmation(ctx, 2);
        return true;
      }
      state.maxTotal = null;
      say(
        ctx,
        hinglish
          ? `Order ho gaya! ${result.order.restaurant.name} se lagbhag ${result.order.eta_minutes} minute mein pahunch jayega.`
          : `Done. ${result.order.restaurant.name} has your order, and it should reach you in about ${result.order.eta_minutes} minutes.`,
      );
      return true;
    }
    case "no":
      state.pending = null;
      say(
        ctx,
        hinglish
          ? "Theek hai, order nahi kiya. Cart waisa hi hai. Kya badalna hai?"
          : "No problem, nothing was ordered. Your cart is still there. What would you like to change?",
      );
      return true;
    case "unclear":
      state.pending = { ...pending, turn: state.turn };
      say(
        ctx,
        hinglish
          ? "Pakka karne ke liye: order karna hai to \"haan\" boliye, warna bataiye kya badalna hai."
          : "Just to be sure: reply \"yes\" to place this order, or tell me what to change.",
      );
      ctx.writer.write({ type: "data-confirm", data: { stage: pending.stage, total: pending.total } });
      return true;
    case "other":
      state.pending = null;
      return false;
  }
}

/** The question itself is written by code, so a preview is always followed by a clear one. */
function askForConfirmation(ctx: TurnContext, stage: 1 | 2): void {
  const total = ctx.state.pending!.total;
  const hinglish = isHinglish(ctx.userText);
  const amount = `₹${total.toLocaleString("en-IN")}`;
  const limit = `₹${HIGH_VALUE_THRESHOLD.toLocaleString("en-IN")}`;
  if (stage === 2) {
    say(ctx, hinglish
      ? `Ye order ${amount} ka hai, ${limit} se zyada. Ek baar aur confirm kar dijiye: order karun?`
      : `This order is ${amount}, which is above ${limit}, so I need you to confirm once more. Should I place it?`);
  } else {
    say(ctx, hinglish ? `Total ${amount}. Order kar dun?` : `The total is ${amount}. Should I place this order?`);
  }
  ctx.writer.write({ type: "data-confirm", data: { stage, total } });
}

async function withinDailyLimits({ db, user }: TurnInput): Promise<boolean> {
  const everyone = Number(process.env.GENIE_DAILY_TURN_LIMIT) || 400;
  return (await takeSlot(db, `genie:${user.id}`, PER_USER_DAILY_TURNS, DAY)) && takeSlot(db, "genie:all", everyone, DAY);
}

/** Chat bubbles show plain text, and some models send markdown whatever the prompt says. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:#+|[-*•])\s+/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

type StepUsage = { inputTokens?: number; outputTokens?: number };

/** One row per provider request. Successful attempts line up with model steps, in order. */
async function logAttempts(db: Db, userId: string, attempts: Attempt[], steps: StepUsage[]) {
  if (!attempts.length) return;
  let step = 0;
  const rows = attempts.map((a) => {
    const usage = a.outcome === "ok" ? steps[step++] : undefined;
    return { userId, ...a, inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0 };
  });
  await db.insert(llmUsage).values(rows).catch((error: unknown) => console.error("[genie] could not log usage", error));
}

/** Returns false if no provider answered at all, so the caller can fall back to basic mode. */
async function runModelTurn(input: TurnInput, ctx: TurnContext, cart: ToolOutput, candidates: Candidate[]): Promise<boolean> {
  const tools: ToolSet = {};
  for (const tool of ctx.mcp.tools) {
    if (!(MODEL_TOOLS as readonly string[]).includes(tool.name)) continue;
    tools[tool.name] = dynamicTool({
      description: tool.description ?? "",
      inputSchema: jsonSchema<unknown>(tool.inputSchema as JSONSchema7),
      execute: (args) => guardedCall(ctx, tool.name, (args ?? {}) as Record<string, unknown>),
      toModelOutput: ({ output }) => ({ type: "text", value: forModel(tool.name, output) }),
    });
  }

  const attempts: Attempt[] = [];
  let failure: unknown = null;
  const result = streamText({
    model: fallbackModel(candidates, (attempt) => attempts.push(attempt)),
    instructions: `${SYSTEM_PROMPT}\n\n${turnContext({ diner: dinerSummary(input.user, null), avoid: ctx.state.avoid, maxTotal: ctx.state.maxTotal, cart, shown: ctx.state.shown, text: input.text })}`,
    messages: [...input.history, { role: "user", content: input.text }],
    tools,
    temperature: 0.2,
    maxRetries: 0,
    abortSignal: input.signal,
    // A shown preview ends the turn: the next move belongs to the user.
    stopWhen: [isStepCount(MAX_STEPS), () => ctx.state.pending?.turn === ctx.state.turn],
    onError: ({ error }) => {
      failure = error;
    },
  });

  let produced = false;
  /** Text shown, or anything beyond looking things up. Until then a restart repeats nothing. */
  let committed = false;
  let cartTouched = false;
  let reply = "";
  // Replies are a sentence or two. Holding each until it is whole means a dropped connection never shows half of one.
  let held = "";
  for await (const chunk of toUIMessageStream<ToolSet, GenieMessage>({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false })) {
    if (chunk.type === "error") break;
    if (chunk.type === "text-delta" || chunk.type.startsWith("tool-")) produced = true;
    if (chunk.type === "text-start") continue;
    if (chunk.type === "text-delta") {
      held += chunk.delta;
      continue;
    }
    if (chunk.type === "text-end") {
      const whole = plainText(held);
      held = "";
      if (!whole) continue;
      say(ctx, whole);
      reply += `${whole}\n`;
      committed = true;
      continue;
    }
    if (chunk.type === "tool-input-available" && !READ_ONLY.has(chunk.toolName)) {
      committed = true;
      cartTouched ||= chunk.toolName === "add_to_cart";
    }
    // Show the arguments that were really sent, after the user's limits were attached.
    const shown = chunk.type === "tool-input-available" ? { ...chunk, input: withUserLimits(ctx, chunk.toolName, (chunk.input ?? {}) as Record<string, unknown>) } : chunk;
    ctx.writer.write(shown);
  }
  const steps = await Promise.resolve(result.steps).then((all) => all.map((s) => s.usage), () => []);
  await logAttempts(input.db, input.user.id, attempts, steps);
  if (input.signal?.aborted) return true;
  if (!failure) {
    if (!produced) return false;
    if (ctx.found) ctx.state.shown = inMentionedOrder(ctx.found, reply);
    const answered = attempts.filter((a) => a.outcome === "ok");
    ctx.writer.write({
      type: "data-engine",
      data: {
        mode: "ai",
        models: [...new Set(answered.map((a) => a.model))],
        requests: attempts.length,
        input_tokens: steps.reduce((n, s) => n + (s.inputTokens ?? 0), 0),
        output_tokens: steps.reduce((n, s) => n + (s.outputTokens ?? 0), 0),
      },
    });
    return true;
  }
  if (!committed) return false;
  // Something was already said or changed, so restarting in basic mode could repeat an action.
  if (ctx.state.pending?.turn === ctx.state.turn) return true;
  await ctx.queue;
  say(ctx, `I lost my connection partway through.${cartTouched ? " Please check the cart before you say yes." : " Please ask me that again."}`);
  if (cartTouched) await tracedCall(ctx, "preview_order");
  return true;
}
