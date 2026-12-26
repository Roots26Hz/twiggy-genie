import { APICallError, createUIMessageStream, readUIMessageStream } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { GenieMessage } from "../src/lib/genie";
import { openMcpSession } from "../src/server/agent/mcp-client";
import { endIfStalled, type Candidate } from "../src/server/agent/providers";
import { inMentionedOrder, initialState, type AgentState } from "../src/server/agent/toolbox";
import { plainText, runTurn } from "../src/server/agent/turn";
import type { Db } from "../src/server/db/client";
import { llmUsage, type User } from "../src/server/db/schema";
import { changeCart, viewCart } from "../src/server/domain/cart";
import { listOrders } from "../src/server/domain/orders";
import { handleMcp } from "../src/server/mcp/handler";
import { makeUser, testDb } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

type Scripted = { tool: string; args?: Record<string, unknown> } | { parallel: { tool: string; args?: Record<string, unknown> }[] } | { text: string };
let modelSeq = 0;

/** A model that follows a script, one entry per step. */
function scripted(steps: Scripted[]): Candidate {
  const queue = [...steps];
  const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
  const model = new MockLanguageModelV4({
    doStream: async () => {
      const step = queue.shift() ?? { text: "Done." };
      const body = "text" in step
        ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step.text }, { type: "text-end", id: "t" }]
        : ("parallel" in step ? step.parallel : [step]).map((c) => ({ type: "tool-call", toolCallId: `c${Math.random()}`, toolName: c.tool, input: JSON.stringify(c.args ?? {}) }));
      const reason = "text" in step ? "stop" : "tool-calls";
      return { stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, ...body, { type: "finish", finishReason: { unified: reason, raw: undefined }, usage }] as never }) };
    },
  });
  return { provider: "mock", modelId: `m${modelSeq++}`, model };
}
function failing(statusCode: number): Candidate {
  const model = new MockLanguageModelV4({
    doStream: async () => {
      throw new APICallError({ message: "quota", url: "x", requestBodyValues: {}, statusCode });
    },
  });
  return { provider: "mock", modelId: `down${modelSeq++}`, model };
}

function chat(user: User) {
  const state: AgentState = structuredClone(initialState);
  return {
    state,
    async send(text: string, candidates: Candidate[] = [], action?: "preview") {
      const mcp = await openMcpSession(db, user.id, ((url: string | URL, init?: RequestInit) => handleMcp(db, new Request(url, init))) as typeof fetch);
      const stream = createUIMessageStream<GenieMessage>({
        execute: async ({ writer }) => {
          writer.write({ type: "start" });
          await runTurn({ db, user, mcp, state, history: [], text, writer, candidates, action });
          writer.write({ type: "finish" });
        },
        onError: (e) => {
          throw e;
        },
      });
      let message: GenieMessage | undefined;
      for await (const m of readUIMessageStream<GenieMessage>({ stream })) message = m;
      await mcp.close();
      const parts = message!.parts;
      return {
        text: parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" "),
        tools: parts.flatMap((p) => (p.type === "dynamic-tool" ? [p.toolName] : [])),
        confirm: parts.find((p) => p.type === "data-confirm")?.data,
        engine: parts.find((p) => p.type === "data-engine")?.data.mode,
      };
    },
  };
}
const orderCount = async (user: User) => (await listOrders(db, user)).length;

describe("ordering with a model", () => {
  it("previews, waits for yes, then places through code without the model", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    const first = await c.send("a masala dosa please", [scripted([{ tool: "search_restaurants", args: { query: "masala dosa" } }, { tool: "add_to_cart", args: { dish_id: "D0001" } }, { tool: "preview_order" }, { text: "MUST NOT APPEAR" }])]);
    expect(first).toMatchObject({ tools: ["search_restaurants", "add_to_cart", "preview_order"], confirm: { stage: 1, total: 343 }, engine: "ai" });
    expect(first.text).toBe("The total is ₹343. Should I place this order?");
    expect(await orderCount(user)).toBe(0);
    const second = await c.send("yes", [failing(500)]);
    expect(second.tools).toEqual(["place_order"]);
    expect(await orderCount(user)).toBe(1);
  });
  it("cannot place an order even if the model tries", async () => {
    const { user } = await makeUser(db);
    const result = await chat(user).send("order a dosa", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }, { tool: "place_order", args: { confirmation_id: "x" } }, { text: "ok" }])]);
    expect(result.confirm).toBeUndefined();
    expect(await orderCount(user)).toBe(0);
  });
  it.each(["ok", "hmm maybe", "👍"])("does not order on %j, and still accepts a yes afterwards", async (reply) => {
    const { user } = await makeUser(db);
    const c = chat(user);
    await c.send("dosa", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }, { tool: "preview_order" }])]);
    expect((await c.send(reply)).tools).toEqual([]);
    expect(await orderCount(user)).toBe(0);
    await c.send("yes");
    expect(await orderCount(user)).toBe(1);
  });
  it("lets a yes expire once the conversation has moved on", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    await c.send("dosa", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }, { tool: "preview_order" }])]);
    await c.send("what else is good here?", [scripted([{ text: "The vada is popular." }])]);
    await c.send("yes", [scripted([{ text: "Yes to what?" }])]);
    expect(await orderCount(user)).toBe(0);
  });
  it("asks twice above ₹2,000", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    await c.send("six dosas", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001", quantity: 6 } }, { tool: "preview_order" }])]);
    const once = await c.send("yes");
    expect(once.confirm).toEqual({ stage: 2, total: 2058 });
    expect(await orderCount(user)).toBe(0);
    await c.send("yes");
    expect(await orderCount(user)).toBe(1);
  });
  it("enforces an allergy and a limit from the chat even when the model forgets both", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    await c.send("lemon rice, no peanuts", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0010" } }, { text: "x" }])]);
    expect((await viewCart(db, user)).items).toEqual([]);
    await c.send("a dosa under 300", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }, { text: "x" }])]);
    expect((await viewCart(db, user)).items).toEqual([]);
    expect(c.state).toMatchObject({ avoid: ["peanut"], maxTotal: 300 });
  });
  it("runs parallel calls in order and ignores a repeated add", async () => {
    const { user } = await makeUser(db);
    const genie = chat(user);
    const add = { tool: "add_to_cart", args: { dish_id: "D0001" } };
    const reply = await genie.send("order the mysore masala dosa", [scripted([{ parallel: [add, add, { tool: "preview_order" }] }])]);
    expect((await viewCart(db, user)).item_count).toBe(1);
    expect(reply.confirm).toEqual({ stage: 1, total: 343 });
  });

  it("does not let the model cancel an order the user did not ask to cancel", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    await c.send("dosa", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }, { tool: "preview_order" }])]);
    await c.send("yes");
    const [order] = await listOrders(db, user);
    await c.send("how long will it take?", [scripted([{ tool: "cancel_order", args: { order_id: order!.order_id } }, { text: "x" }])]);
    expect((await listOrders(db, user))[0]!.status).toBe("PLACED");
    await c.send("cancel my order", [scripted([{ tool: "cancel_order", args: { order_id: order!.order_id } }, { text: "Cancelled." }])]);
    expect((await listOrders(db, user))[0]!.status).toBe("CANCELLED");
  });
});

it("previews from the cart button without a model, and still waits for yes", async () => {
  const { user } = await makeUser(db);
  const c = chat(user);
  expect((await c.send("Review my order", [failing(500)], "preview")).confirm).toBeUndefined();
  await changeCart(db, user, { dish_id: "D0001", quantity: 1 });
  expect(await c.send("Review my order", [failing(500)], "preview")).toMatchObject({ tools: ["preview_order"], confirm: { stage: 1 } });
  expect(await orderCount(user)).toBe(0);
  await c.send("yes");
  expect(await orderCount(user)).toBe(1);
});

it("asks what to eat when the first message is a bare yes", async () => {
  const { user } = await makeUser(db);
  const reply = await chat(user).send("yes", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }])]);
  expect(reply.text).toContain("What would you like to eat?");
  expect((await viewCart(db, user)).items).toEqual([]);
});

it("does not show a bill after a failed cart change until the model has corrected it", async () => {
  const { user } = await makeUser(db);
  const genie = chat(user);
  await genie.send("order the mysore masala dosa", [scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }, { tool: "preview_order" }])]);
  const before = (await viewCart(db, user)).items[0]!;
  const reply = await genie.send("swap it for something milder", [
    scripted([
      { parallel: [{ tool: "add_to_cart", args: { dish_id: "D0009", mode: "set", quantity: 0 } }, { tool: "add_to_cart", args: { dish_id: "D0002" } }, { tool: "preview_order" }] },
      { tool: "add_to_cart", args: { dish_id: "D0001", mode: "set", quantity: 0 } },
      { tool: "preview_order" },
    ]),
  ]);
  const after = await viewCart(db, user);
  expect(before.dish_id).toBe("D0001");
  expect(after.items.map((i) => i.dish_id)).toEqual(["D0002"]);
  expect(reply.confirm).toEqual({ stage: 1, total: after.total });
});

it("shows plain text when a model sends markdown", () => {
  expect(plainText("**Two options:**\n\n- Idli Sambar\n- Medu Vada")).toBe("Two options:\nIdli Sambar\nMedu Vada");
});

it("lists shown dishes in the order the reply named them", () => {
  const dish = (name: string, restaurant: string) => ({ dish_id: name + restaurant, name, price: 1, restaurant });
  const found = [dish("Jeera Rice", "Dragon Express 9"), dish("Kadai Paneer", "Tadka Express 33"), dish("Dal Fry", "Tadka Express 33")];
  const order = (reply: string) => inMentionedOrder(found, reply).map((d) => d.name);
  expect(order("Try Tadka Express or Dragon Express.")).toEqual(["Kadai Paneer", "Dal Fry", "Jeera Rice"]);
  expect(order("Dal Fry from Tadka Express, or Jeera Rice?")[0]).toBe("Dal Fry");
  expect(order("What sounds good?")).toEqual(["Jeera Rice", "Kadai Paneer", "Dal Fry"]);
});

describe("provider fallback", () => {
  it("moves to the next provider on a rate limit and logs both attempts", async () => {
    const { user } = await makeUser(db);
    const result = await chat(user).send("hello", [failing(429), scripted([{ text: "Hi, what would you like?" }])]);
    expect(result).toMatchObject({ text: "Hi, what would you like?", engine: "ai" });
    const rows = await db.select().from(llmUsage).where(eq(llmUsage.userId, user.id));
    expect(rows.map((r) => [r.outcome, r.inputTokens])).toEqual([["rate_limited", 0], ["ok", 10]]);
  });
  it("finishes in basic mode when providers drop out after a search", async () => {
    const { user } = await makeUser(db);
    let calls = 0;
    const search = scripted([{ tool: "search_restaurants", args: { query: "masala dosa" } }]);
    const flaky = new MockLanguageModelV4({
      doStream: async (options) => {
        if (calls++) throw new APICallError({ message: "quota", url: "x", requestBodyValues: {}, statusCode: 429 });
        return search.model.doStream(options);
      },
    });
    const reply = await chat(user).send("order a masala dosa", [{ provider: "mock", modelId: `flaky${modelSeq++}`, model: flaky }]);
    expect(reply.engine).toBe("basic");
    expect(reply.confirm?.stage).toBe(1);
  });

  /** Streams some of its answer, then the connection dies. */
  const dying = (chunks: Record<string, unknown>[]): Candidate => ({
    provider: "mock",
    modelId: `dying${modelSeq++}`,
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(c) {
            for (const chunk of [{ type: "stream-start", warnings: [] }, ...chunks]) c.enqueue(chunk as never);
            c.enqueue({ type: "error", error: new Error("socket closed") } as never);
            c.close();
          },
        }),
      }),
    }),
  });

  it("never shows half a reply when the connection drops", async () => {
    const { user } = await makeUser(db);
    const reply = await chat(user).send("order a masala dosa", [dying([{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Kung" }])]);
    expect(reply.text).not.toContain("Kung");
    expect(reply.text).not.toContain("lost my connection");
    expect(reply.confirm?.stage).toBe(1);
  });

  it("treats a stream that goes quiet as a dropped connection", async () => {
    let stalled = 0;
    const silent = new ReadableStream<{ type: string }>({ start: (c) => c.enqueue({ type: "text-start" }) });
    const seen: string[] = [];
    for await (const chunk of endIfStalled(silent, () => (stalled += 1), 20)) seen.push(chunk.type);
    expect(seen).toEqual(["text-start", "error"]);
    expect(stalled).toBe(1);
  });

  it("shows the bill if the connection drops after the cart changed", async () => {
    const { user } = await makeUser(db);
    const add = scripted([{ tool: "add_to_cart", args: { dish_id: "D0001" } }]);
    let calls = 0;
    const model = new MockLanguageModelV4({
      doStream: async (options) => {
        if (calls++) throw new APICallError({ message: "quota", url: "x", requestBodyValues: {}, statusCode: 429 });
        return add.model.doStream(options);
      },
    });
    const reply = await chat(user).send("order the mysore masala dosa", [{ provider: "mock", modelId: `cut${modelSeq++}`, model }]);
    expect(reply.text).toContain("lost my connection");
    expect(reply.confirm).toEqual({ stage: 1, total: 343 });
    expect((await viewCart(db, user)).item_count).toBe(1);
  });

  it("answers in basic mode when every provider is down", async () => {
    const { user } = await makeUser(db, { diet: "veg", allergens: ["peanut"] });
    const result = await chat(user).send("order something spicy under 300 that arrives in 30 minutes, no peanuts", [failing(429), failing(503)]);
    expect(result).toMatchObject({ engine: "basic", confirm: { stage: 1 } });
    const cart = await viewCart(db, user);
    expect(cart.total).toBeLessThanOrEqual(300);
    expect(cart.eta_minutes).toBeLessThanOrEqual(30);
  });
});

describe("basic mode conversations", () => {
  it("handles make it two, one more, swap, remove and yes", async () => {
    const { user } = await makeUser(db, { city: "Bengaluru" });
    const c = chat(user);
    await c.send("order kadai paneer");
    const before = (await viewCart(db, user)).items[0]!;
    expect(before.name).toContain("Kadai Paneer");
    await c.send("make it two");
    expect((await viewCart(db, user)).item_count).toBe(2);
    await c.send("add one more");
    expect((await viewCart(db, user)).item_count).toBe(3);
    await c.send("swap the paneer for something less spicy");
    const after = (await viewCart(db, user)).items;
    expect(after).toHaveLength(1);
    expect(after[0]!.quantity).toBe(3);
    expect(after[0]!.spice_level).toBeLessThan(before.spice_level);
    expect((await c.send("yes")).tools).toEqual(["place_order"]);
    expect(await orderCount(user)).toBe(1);
  });
  it.each(["something nice", "make it two"])("asks one question for %j", async (text) => {
    const { user } = await makeUser(db, { diet: "veg", city: "Delhi" });
    const result = await chat(user).send(text);
    expect(result.tools).toEqual([]);
    expect(result.text.match(/\?/g)).toHaveLength(1);
  });
  it("explains a refusal and shows alternatives without adding them", async () => {
    const { user } = await makeUser(db, { allergens: ["shellfish"], city: "Chennai" });
    const result = await chat(user).send("I want prawn curry");
    expect(result.text).toContain("Prawn Curry contains shellfish");
    expect((await viewCart(db, user)).items).toEqual([]);
  });
  it("does not substitute another restaurant for one that does not exist (intent 6)", async () => {
    const { user } = await makeUser(db, { allergens: ["peanut"] });
    const result = await chat(user).send("order from Spice House 7, whatever they recommend");
    expect(result.text).toContain("can't find a restaurant called Spice House 7");
    expect((await viewCart(db, user)).items).toEqual([]);
  });
  it("orders from a named restaurant, and not from a closed one", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    expect((await c.send("order from Spice Junction 13")).text).toContain("closed right now");
    expect((await c.send("order from Chaat Hub 1")).confirm?.stage).toBe(1);
    expect((await viewCart(db, user)).restaurant?.restaurant_id).toBe("R001");
  });
  it("understands Hinglish", async () => {
    const { user } = await makeUser(db);
    const c = chat(user);
    const first = await c.send("kuch teekha mangwao 300 ke andar");
    expect(first.text).toContain("Order kar dun?");
    expect((await viewCart(db, user)).total).toBeLessThanOrEqual(300);
    expect((await c.send("haan kar do")).text).toContain("Order ho gaya");
  });
});
