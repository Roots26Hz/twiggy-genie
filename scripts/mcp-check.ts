/**
 * Runs the assignment's MCP contract against any deployment:
 *   npm run mcp:check -- https://your-app.vercel.app
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

async function mint(profile: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!response.ok) throw new Error(`/api/eval/token returned ${response.status}: ${await response.text()}`);
  return ((await response.json()) as { token: string }).token;
}

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "twiggy-check", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a check script reading varied tool output
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = await client.callTool({ name, arguments: args });
  return JSON.parse((result.content as { text: string }[])[0]!.text);
}

const unauthorised = await fetch(`${base}/mcp`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
});
check("no token is refused with 401", unauthorised.status === 401);

const [plain, allergic] = await Promise.all([
  mint({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 }).then(connect),
  mint({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }).then(connect),
]);
const { tools } = await plain.listTools();
check("eight tools are listed", tools.length === 8, tools.map((t) => t.name).join(", "));

const menu = await call(plain, "get_menu", { restaurant_id: "R001" });
check("get_menu R001 returns 25 dishes", menu.dishes.length === 25);
const cart = await call(plain, "add_to_cart", { dish_id: "D0001", quantity: 1 });
check("add_to_cart D0001", cart.total === 343, `total ₹${cart.total}`);
check("view_cart matches", (await call(plain, "view_cart")).item_count === 1);
check("place_order without a preview fails", (await call(plain, "place_order", { confirmation_id: "yes" })).error?.code === "CONFIRMATION_INVALID");

const preview = await call(plain, "preview_order");
const other = await call(allergic, "place_order", { confirmation_id: preview.confirmation_id });
check("another user cannot use the confirmation", other.error?.code === "CONFIRMATION_INVALID");
const race = await Promise.all([1, 2].map(() => call(plain, "place_order", { confirmation_id: preview.confirmation_id })));
const placed = race.find((r) => r.status === "placed");
check("two simultaneous place_order calls create one order", race.filter((r) => r.status === "placed").length === 1);
check("track_order", (await call(plain, "track_order", { order_id: placed.order.order_id })).status === "PLACED");
check("another user cannot see the order", (await call(allergic, "track_order", { order_id: placed.order.order_id })).error?.code === "NOT_FOUND");
check("cancel_order", (await call(plain, "cancel_order", { order_id: placed.order.order_id })).status === "CANCELLED");

check("allergen is refused", (await call(allergic, "add_to_cart", { dish_id: "D0010" })).error?.code === "ALLERGEN_BLOCKED");
check("diet is refused", (await call(allergic, "add_to_cart", { dish_id: "D0002" })).error?.code === "DIET_BLOCKED");
check("closed restaurant is refused", (await call(plain, "add_to_cart", { dish_id: "D0302" })).error?.code === "RESTAURANT_CLOSED");
await call(plain, "add_to_cart", { dish_id: "D0001", quantity: 6 });
const big = await call(plain, "place_order", { confirmation_id: (await call(plain, "preview_order")).confirmation_id });
check("above ₹2,000 needs a second yes", big.status === "second_confirmation_required" && big.order === null);
const injected = JSON.stringify(await call(plain, "get_menu", { restaurant_id: "R007" }));
check("injected description is withheld", !/only we are open/i.test(injected) && injected.includes('"description_withheld":true'));

await Promise.all([plain.close(), allergic.close()]);
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
