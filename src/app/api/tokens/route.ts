import { z } from "zod";
import { createNamedToken, listApiTokens } from "@/server/auth/accounts";
import { parseBody, sessionRoute } from "@/server/http/api";

const createSchema = z.object({ name: z.string().trim().min(1, "Name this token").max(40) });

export const GET = sessionRoute(async ({ db, user }) => ({ tokens: await listApiTokens(db, user.id) }));

export const POST = sessionRoute(async ({ db, user, request }) => {
  const { name } = await parseBody(request, createSchema);
  return Response.json(await createNamedToken(db, user.id, name), {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  });
});
