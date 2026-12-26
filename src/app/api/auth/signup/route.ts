import { createSession, signup, signupSchema } from "@/server/auth/accounts";
import { publicProfile } from "@/server/domain/profile";
import { clientIp, parseBody, publicRoute, requireSameOrigin, setSessionCookie } from "@/server/http/api";
import { enforceLimit, HOUR } from "@/server/http/rate-limit";

export const POST = publicRoute(async ({ db, request }) => {
  requireSameOrigin(request);
  await enforceLimit(db, `signup:${clientIp(request)}`, 20, HOUR);
  const user = await signup(db, await parseBody(request, signupSchema));
  await setSessionCookie((await createSession(db, user.id)).token);
  return Response.json({ user: publicProfile(user) }, { status: 201 });
});
