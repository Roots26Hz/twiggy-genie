import { getDish } from "@/server/domain/search";
import { userRoute } from "@/server/http/api";

export const GET = userRoute<{ id: string }>(({ db, user, params }) => getDish(db, user, params.id.toUpperCase()));
