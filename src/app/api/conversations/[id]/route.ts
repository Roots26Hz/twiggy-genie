import { z } from "zod";
import { loadMessages, ownConversation } from "@/server/agent/conversations";
import { parse, userRoute } from "@/server/http/api";

export const GET = userRoute<{ id: string }>(async ({ db, user, params }) => {
  const conversation = await ownConversation(db, user.id, parse(z.uuid("Unknown conversation"), params.id));
  return { id: conversation.id, title: conversation.title, messages: await loadMessages(db, conversation.id) };
});
