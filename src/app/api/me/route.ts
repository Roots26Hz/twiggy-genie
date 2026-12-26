import { profileUpdateSchema, publicProfile, updateProfile } from "@/server/domain/profile";
import { parseBody, sessionRoute, userRoute } from "@/server/http/api";

export const GET = userRoute(async ({ user }) => ({ user: publicProfile(user) }));

export const PATCH = sessionRoute(async ({ db, user, request }) => ({
  user: publicProfile(await updateProfile(db, user, await parseBody(request, profileUpdateSchema))),
}));
