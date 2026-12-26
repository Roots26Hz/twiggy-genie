import { createMcpHandler } from "@modelcontextprotocol/server";
import { userForApiToken } from "../auth/accounts";
import type { Db } from "../db/client";
import { bearerToken } from "../http/api";
import { MINUTE, takeSlot } from "../http/rate-limit";
import { createTwiggyServer } from "./server";

/** Safe to open to any origin: access needs a bearer token, and cookies are never read here. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "*, Authorization",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
};

function rpcError(status: number, code: number, message: string, headers: Record<string, string> = {}) {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code, message } },
    { status, headers: { ...CORS, ...headers } },
  );
}

/** Stateless Streamable HTTP. Every request is authenticated on its own. */
export async function handleMcp(db: Db, request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  const token = bearerToken(request);
  const user = token ? await userForApiToken(db, token) : null;
  if (!user) {
    const challenge = token
      ? 'Bearer realm="twiggy", error="invalid_token", error_description="Unknown, expired or revoked token"'
      : 'Bearer realm="twiggy"';
    return rpcError(401, -32001, "Send a valid Twiggy token as 'Authorization: Bearer <token>'.", {
      "WWW-Authenticate": challenge,
    });
  }
  if (!(await takeSlot(db, `mcp:${user.id}`, 300, MINUTE))) {
    return rpcError(429, -32002, "Too many requests. Wait a minute and try again.", { "Retry-After": "60" });
  }

  const handler = createMcpHandler(() => createTwiggyServer(db, user), {
    onerror: (error) => console.error("[mcp]", error.message),
  });
  const response = await handler.fetch(request);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}
