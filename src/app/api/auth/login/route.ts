import { createSession, login, loginSchema } from "@/server/auth/accounts";
import { publicProfile } from "@/server/domain/profile";
import { clientIp, parseBody, publicRoute, requireSameOrigin, setSessionCookie } from "@/server/http/api";
import { enforceLimit, MINUTE } from "@/server/http/rate-limit";

export const POST = publicRoute(async ({ db, request }) => {
  requireSameOrigin(request);
  const input = await parseBody(request, loginSchema);
  await enforceLimit(db, `login-ip:${clientIp(request)}`, 30, 15 * MINUTE);
  await enforceLimit(db, `login-email:${input.email}`, 10, 15 * MINUTE);
  const user = await login(db, input);
  await setSessionCookie((await createSession(db, user.id)).token);
  return { user: publicProfile(user) };
});
