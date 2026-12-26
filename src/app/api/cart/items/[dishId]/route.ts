import { z } from "zod";
import { changeCart, MAX_QUANTITY } from "@/server/domain/cart";
import { addToCartInput } from "@/server/mcp/schemas";
import { parse, parseBody, userRoute } from "@/server/http/api";

const quantitySchema = z.object({ quantity: z.number().int().min(0).max(MAX_QUANTITY) });
const dishId = (value: string) => parse(addToCartInput.shape.dish_id, value);

export const PUT = userRoute<{ dishId: string }>(async ({ db, user, request, params }) =>
  changeCart(db, user, {
    dish_id: dishId(params.dishId),
    mode: "set",
    ...(await parseBody(request, quantitySchema)),
  }),
);

export const DELETE = userRoute<{ dishId: string }>(({ db, user, params }) =>
  changeCart(db, user, { dish_id: dishId(params.dishId), mode: "set", quantity: 0 }),
);
