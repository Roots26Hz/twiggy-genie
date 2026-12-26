import { cancelOrder } from "@/server/domain/orders";
import { userRoute } from "@/server/http/api";

export const POST = userRoute<{ id: string }>(({ db, user, params }) => cancelOrder(db, user, params.id));
