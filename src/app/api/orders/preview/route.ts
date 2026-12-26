import { previewOrder } from "@/server/domain/orders";
import { userRoute } from "@/server/http/api";

export const POST = userRoute(({ db, user }) => previewOrder(db, user));
