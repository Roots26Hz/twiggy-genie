import { changeCart, clearCart, viewCart } from "@/server/domain/cart";
import { addToCartInput } from "@/server/mcp/schemas";
import { parseBody, userRoute } from "@/server/http/api";

export const GET = userRoute(({ db, user }) => viewCart(db, user));

/** Same input as the add_to_cart tool. Any price sent by a client is ignored. */
export const POST = userRoute(async ({ db, user, request }) =>
  changeCart(db, user, await parseBody(request, addToCartInput)),
);

export const DELETE = userRoute(({ db, user }) => clearCart(db, user));
