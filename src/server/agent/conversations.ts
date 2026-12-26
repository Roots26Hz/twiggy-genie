import { and, asc, desc, eq } from "drizzle-orm";
import type { ModelMessage } from "ai";
import type { GenieMessage } from "@/lib/genie";
import type { Db } from "../db/client";
import { conversations, messages } from "../db/schema";
import { DomainError } from "../domain/errors";
import { redactUserText } from "./redact";
import { initialState, type AgentState } from "./toolbox";

export type Conversation = typeof conversations.$inferSelect;

export async function openConversation(db: Db, userId: string, id: string | undefined, firstText: string): Promise<Conversation> {
  if (id) return ownConversation(db, userId, id);
  const [created] = await db
    .insert(conversations)
    .values({ userId, title: firstText.slice(0, 60), state: initialState })
    .returning();
  return created!;
}

export async function ownConversation(db: Db, userId: string, id: string): Promise<Conversation> {
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "That conversation does not exist.");
  return row;
}

export const agentState = (c: Conversation): AgentState => ({ ...initialState, ...(c.state as Partial<AgentState>) });

export async function saveState(db: Db, id: string, state: AgentState): Promise<void> {
  await db.update(conversations).set({ state, updatedAt: new Date() }).where(eq(conversations.id, id));
}

export async function saveMessage(db: Db, conversationId: string, message: Pick<GenieMessage, "id" | "role" | "parts">) {
  await db.insert(messages).values({ ...message, conversationId }).onConflictDoNothing();
}

export async function loadMessages(db: Db, conversationId: string): Promise<GenieMessage[]> {
  const rows = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt));
  return rows.map((r) => ({ id: r.id, role: r.role as GenieMessage["role"], parts: r.parts as GenieMessage["parts"] }));
}

export async function listConversations(db: Db, userId: string) {
  return db
    .select({ id: conversations.id, title: conversations.title, updated_at: conversations.updatedAt })
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt))
    .limit(30);
}

const HISTORY_MESSAGES = 8;

/**
 * Recent text only. Tool results are not replayed: the live cart and the last dishes
 * shown are added to each prompt instead, which is current and far shorter.
 */
export function modelHistory(past: GenieMessage[]): ModelMessage[] {
  const history: ModelMessage[] = [];
  for (const message of past.slice(-HISTORY_MESSAGES)) {
    const text = message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ").trim();
    if (!text || message.role === "system") continue;
    history.push({ role: message.role, content: redactUserText(text) });
  }
  while (history[0]?.role === "assistant") history.shift();
  return history;
}
