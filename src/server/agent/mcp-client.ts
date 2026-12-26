import { Client, StreamableHTTPClientTransport, type Tool } from "@modelcontextprotocol/client";
import { and, eq, lt } from "drizzle-orm";
import { createApiToken, INTERNAL_TOKEN_NAME } from "../auth/accounts";
import type { Db } from "../db/client";
import { apiTokens } from "../db/schema";

/** Set from configuration, never from the request's Host header, because a user token is sent there. */
export function appUrl(): string {
  const { APP_URL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL, PORT } = process.env;
  if (APP_URL) return APP_URL.replace(/\/$/, "");
  if (VERCEL_ENV === "production" && VERCEL_PROJECT_PRODUCTION_URL) return `https://${VERCEL_PROJECT_PRODUCTION_URL}`;
  if (VERCEL_URL) return `https://${VERCEL_URL}`;
  return `http://localhost:${PORT ?? 3000}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- validated by the server's output schemas
export type ToolOutput = any;

export interface McpSession {
  tools: Tool[];
  call(name: string, args?: Record<string, unknown>): Promise<ToolOutput>;
  close(): Promise<void>;
}

/** Genie talks to /mcp like any other assistant: over HTTP, with the user's own token. */
export async function openMcpSession(db: Db, userId: string, fetchImpl?: typeof fetch): Promise<McpSession> {
  const { token, id } = await createApiToken(db, userId, INTERNAL_TOKEN_NAME, 5 * 60_000);
  const client = new Client({ name: "twiggy-genie-web", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${appUrl()}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    }),
  );
  const { tools } = await client.listTools();
  return {
    tools,
    async call(name, args = {}) {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "{}";
      try {
        return JSON.parse(text);
      } catch {
        // Protocol-level refusals, such as invalid arguments, arrive as plain text.
        return { error: { code: "VALIDATION", message: text.slice(0, 300) } };
      }
    },
    async close() {
      await client.close().catch(() => undefined);
      await db.delete(apiTokens).where(eq(apiTokens.id, id));
      // Tidies up after any turn that was cut off before reaching this point.
      await db
        .delete(apiTokens)
        .where(and(eq(apiTokens.userId, userId), eq(apiTokens.name, INTERNAL_TOKEN_NAME), lt(apiTokens.expiresAt, new Date())));
    },
  };
}
