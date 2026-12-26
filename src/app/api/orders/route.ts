import { z } from "zod";
import { listOrders, placeOrder } from "@/server/domain/orders";
import { placeOrderInput } from "@/server/mcp/schemas";
import { parseBody, parseQuery, userRoute } from "@/server/http/api";

const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const GET = userRoute(async ({ db, user, request }) => {
  const { limit, offset } = parseQuery(request, pageSchema);
  return { orders: await listOrders(db, user, limit, offset) };
});

export const POST = userRoute(async ({ db, user, request }) => {
  const result = await placeOrder(db, user, (await parseBody(request, placeOrderInput)).confirmation_id);
  return Response.json(result, { status: result.status === "placed" ? 201 : 202 });
});
