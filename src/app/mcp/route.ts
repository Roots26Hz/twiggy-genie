import { getDb } from "@/server/db/client";
import { handleMcp } from "@/server/mcp/handler";

export const maxDuration = 60;

async function handler(request: Request): Promise<Response> {
  return handleMcp(await getDb(), request);
}

export { handler as GET, handler as POST, handler as DELETE, handler as OPTIONS };
