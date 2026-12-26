import { cookies } from "next/headers";
import { endSession } from "@/server/auth/accounts";
import { publicRoute, requireSameOrigin, SESSION_COOKIE } from "@/server/http/api";

export const POST = publicRoute(async ({ db, request }) => {
  requireSameOrigin(request);
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await endSession(db, token);
  jar.delete(SESSION_COOKIE);
  return { ok: true };
});
