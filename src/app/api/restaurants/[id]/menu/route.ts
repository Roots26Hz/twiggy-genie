import { getMenu } from "@/server/domain/search";
import { menuInput } from "@/server/mcp/schemas";
import { parse, userRoute } from "@/server/http/api";

export const GET = userRoute<{ id: string }>(({ db, user, params }) =>
  getMenu(db, user, parse(menuInput, { restaurant_id: params.id }).restaurant_id),
);
