import { z } from "zod";
import { revokeApiToken } from "@/server/auth/accounts";
import { parse, sessionRoute } from "@/server/http/api";

export const DELETE = sessionRoute<{ id: string }>(async ({ db, user, params }) => {
  await revokeApiToken(db, user.id, parse(z.uuid("Unknown token"), params.id));
  return { ok: true };
});
