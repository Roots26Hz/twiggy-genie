import { trackOrder } from "@/server/domain/orders";
import { userRoute } from "@/server/http/api";

export const GET = userRoute<{ id: string }>(({ db, user, params }) => trackOrder(db, user, params.id));
