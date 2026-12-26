import { createEvalUser, evalTokenSchema } from "@/server/auth/accounts";
import { clientIp, parseBody, publicRoute } from "@/server/http/api";
import { enforceLimit, HOUR } from "@/server/http/rate-limit";

/** Required by the assignment: mints a fresh user with the given profile. */
export const POST = publicRoute(async ({ db, request }) => {
  await enforceLimit(db, `eval:${clientIp(request)}`, 500, HOUR);
  const { token, expires_at } = await createEvalUser(db, await parseBody(request, evalTokenSchema));
  return Response.json({ token, token_type: "Bearer", expires_at }, { headers: { "Cache-Control": "no-store" } });
});
