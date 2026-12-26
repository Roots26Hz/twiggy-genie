import { randomUUID } from "node:crypto";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import type { GenieMessage } from "@/lib/genie";
import { agentState, loadMessages, modelHistory, openConversation, saveMessage, saveState } from "@/server/agent/conversations";
import { openMcpSession } from "@/server/agent/mcp-client";
import { redactUserText } from "@/server/agent/redact";
import { runTurn } from "@/server/agent/turn";
import { parseBody, userRoute } from "@/server/http/api";
import { enforceLimit, MINUTE } from "@/server/http/rate-limit";

export const maxDuration = 120;

const chatSchema = z.object({
  conversation_id: z.uuid().optional(),
  text: z.string().trim().min(1, "Type a message").max(1000, "Keep messages under 1,000 characters"),
  /** Set by the cart's Review button. Handled by code, without a model. */
  action: z.literal("preview").optional(),
});

/** The browser sends only its new message. History and agent state live on the server. */
export const POST = userRoute(async ({ db, user, request }) => {
  await enforceLimit(db, `chat:${user.id}`, 20, MINUTE);
  const { conversation_id, text, action } = await parseBody(request, chatSchema);
  const conversation = await openConversation(db, user.id, conversation_id, text);
  const past = await loadMessages(db, conversation.id);
  await saveMessage(db, conversation.id, { id: randomUUID(), role: "user", parts: [{ type: "text", text }] });

  const stream = createUIMessageStream<GenieMessage>({
    generateId: randomUUID,
    execute: async ({ writer }) => {
      writer.write({ type: "start", messageId: randomUUID() });
      writer.write({ type: "data-conversation", data: { id: conversation.id }, transient: true });
      const state = agentState(conversation);
      const mcp = await openMcpSession(db, user.id);
      try {
        await runTurn({
          db,
          user,
          mcp,
          state,
          history: modelHistory(past),
          text: redactUserText(text),
          action,
          writer,
          signal: request.signal,
        });
      } finally {
        await Promise.all([saveState(db, conversation.id, state), mcp.close()]);
      }
      writer.write({ type: "finish" });
    },
    onEnd: async ({ responseMessage }) => {
      if (responseMessage.parts.length) await saveMessage(db, conversation.id, responseMessage);
    },
    onError: (error) => {
      console.error("[genie] turn failed", error);
      return "Something went wrong on our side. Your cart is safe. Please try again.";
    },
  });
  return createUIMessageStreamResponse({ stream });
});
