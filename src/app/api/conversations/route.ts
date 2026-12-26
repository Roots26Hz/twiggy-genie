import { listConversations } from "@/server/agent/conversations";
import { userRoute } from "@/server/http/api";

export const GET = userRoute(async ({ db, user }) => ({ conversations: await listConversations(db, user.id) }));
