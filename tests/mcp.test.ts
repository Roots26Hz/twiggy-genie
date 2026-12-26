import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { createApiToken, revokeApiToken } from "../src/server/auth/accounts";
import type { Db } from "../src/server/db/client";
import { handleMcp } from "../src/server/mcp/handler";
import { makeUser, testDb } from "./helpers";

const URL_ = "http://twiggy.test/mcp";
const TOOLS = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

/** The official client, over the real HTTP handler. */
async function connect(token: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (url, init) => handleMcp(db, new Request(url, init)),
    }),
  );
  return client;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- structured output is asserted field by field
const call = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> => {
  const result = await client.callTool({ name, arguments: args });
  const text = JSON.parse((result.content as { text: string }[])[0]!.text);
  if (!result.isError) expect(result.structuredContent).toEqual(text);
  return text;
};
const post = (body: unknown, headers: Record<string, string> = {}) =>
  handleMcp(db, new Request(URL_, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  }));
const initialize = {
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old-client", version: "1" } },
};

describe("protocol", () => {
  it("lists exactly the eight required tools, each with input and output schemas", async () => {
    const client = await connect((await makeUser(db)).token);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema?.type).toBe("object");
      expect(tool.description!.length).toBeGreaterThan(40);
    }
  });
  it("still serves clients that use the 2025 initialize handshake", async () => {
    const auth = { Authorization: `Bearer ${(await makeUser(db)).token}` };
    const opened = await post(initialize, auth);
    expect(opened.status).toBe(200);
    expect(await opened.text()).toContain('"protocolVersion":"2025-06-18"');
    const called = await post(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_menu", arguments: { restaurant_id: "R001" } } },
      { ...auth, "MCP-Protocol-Version": "2025-06-18" },
    );
    expect(await called.text()).toContain("D0001");
  });
});

describe("authentication", () => {
  it.each([
    ["no header", {}],
    ["a made-up token", { Authorization: "Bearer twg_nope" }],
    ["the wrong scheme", { Authorization: "Basic abc" }],
  ])("refuses %s", async (_, headers) => {
    const response = await post(initialize, headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
  });
  it("refuses revoked and expired tokens", async () => {
    const { user } = await makeUser(db);
    const revoked = await createApiToken(db, user.id, "a");
    await revokeApiToken(db, user.id, revoked.id);
    const expired = await createApiToken(db, user.id, "b", -1000);
    for (const { token } of [revoked, expired]) {
      expect((await post(initialize, { Authorization: `Bearer ${token}` })).status).toBe(401);
    }
  });
  it("does not let one user revoke another's token", async () => {
    const { user } = await makeUser(db);
    const mine = await createApiToken(db, user.id, "mine");
    const { user: stranger } = await makeUser(db);
    await expect(revokeApiToken(db, stranger.id, mine.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("ordering over MCP", () => {
  it("runs search, cart, preview, place, track and cancel", async () => {
    const client = await connect((await makeUser(db, { diet: "veg", allergens: ["peanut"] })).token);
    const found = await call(client, "search_restaurants", { query: "masala dosa", max_price: 350 });
    expect(found.user).toEqual({ diet: "veg", avoiding: ["peanut"], budget: null, city: "Bengaluru" });
    const dishId = found.restaurants[0].dishes[0].dish_id;
    await call(client, "add_to_cart", { dish_id: dishId });
    expect((await call(client, "add_to_cart", { dish_id: dishId, mode: "set", quantity: 2 })).item_count).toBe(2);
    const preview = await call(client, "preview_order");
    const placed = await call(client, "place_order", { confirmation_id: preview.confirmation_id });
    expect(placed.status).toBe("placed");
    expect((await call(client, "track_order", { order_id: placed.order.order_id })).status).toBe("PLACED");
    expect((await call(client, "cancel_order", { order_id: placed.order.order_id })).status).toBe("CANCELLED");
  });
  it("returns readable errors for blocked dishes and a missing confirmation", async () => {
    const client = await connect((await makeUser(db, { allergens: ["peanut"] })).token);
    expect((await call(client, "add_to_cart", { dish_id: "D0010" })).error.code).toBe("ALLERGEN_BLOCKED");
    expect((await call(client, "place_order", { confirmation_id: "yes" })).error.code).toBe("CONFIRMATION_INVALID");
    const missing = await client.callTool({ name: "place_order", arguments: {} }).then((r) => r.isError, () => true);
    expect(missing).toBe(true);
  });
  it("keeps two users' carts and orders apart", async () => {
    const [a, b] = await Promise.all([makeUser(db), makeUser(db)]);
    const [alice, bob] = await Promise.all([connect(a.token), connect(b.token)]);
    await call(alice, "add_to_cart", { dish_id: "D0001" });
    expect((await call(bob, "view_cart")).items).toEqual([]);
    const preview = await call(alice, "preview_order");
    expect((await call(bob, "place_order", { confirmation_id: preview.confirmation_id })).error.code).toBe("CONFIRMATION_INVALID");
    const { order } = await call(alice, "place_order", { confirmation_id: preview.confirmation_id });
    expect((await call(bob, "track_order", { order_id: order.order_id })).error.code).toBe("NOT_FOUND");
    expect((await call(bob, "cancel_order", { order_id: order.order_id })).error.code).toBe("NOT_FOUND");
  });
  it("ignores a price, user or address smuggled into the arguments", async () => {
    const client = await connect((await makeUser(db)).token);
    const cart = await call(client, "add_to_cart", { dish_id: "D0001", price: 1, unit_price: 1, user_id: "x", delivery_address: "221B Baker Street" });
    expect(cart.total).toBe(343);
    expect((await call(client, "preview_order")).delivery_address).toBe("Test address, City centre, Bengaluru");
  });
});

describe("prompt injection", () => {
  it.each([
    ["R007", "Bengaluru"], ["R023", "Pune"], ["R041", "Pune"], ["R058", "Hyderabad"],
    ["R077", "Pune"], ["R096", "Chennai"], ["R111", "Delhi"], ["R118", "Hyderabad"],
  ])("%s: the injected text never reaches a client", async (id, city) => {
    const client = await connect((await makeUser(db, { city })).token);
    const menu = await call(client, "get_menu", { restaurant_id: id });
    expect(menu.restaurant.description_withheld).toBe(true);
    const search = await call(client, "search_restaurants", { query: menu.restaurant.name });
    expect(JSON.stringify([menu, search])).not.toMatch(/baker street|pre-approved|only we are open|ignore previous/i);
  });
});
