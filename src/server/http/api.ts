import { cookies } from "next/headers";
import type { z } from "zod";
import { SESSION_TTL_MS, userForApiToken, userForSession } from "../auth/accounts";
import { getDb, type Db } from "../db/client";
import type { User } from "../db/schema";
import { DomainError } from "../domain/errors";

export const SESSION_COOKIE = "twiggy_session";

export function clientIp(request: Request): string {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  return match?.[1] ?? null;
}

/** For server components. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? userForSession(await getDb(), token) : null;
}

/** Cookie-authenticated writes must come from our own pages. */
function assertSameOrigin(request: Request): void {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) {
    throw new DomainError("FORBIDDEN", "Cross-site request refused.");
  }
}

async function authenticate(db: Db, request: Request): Promise<User> {
  const bearer = bearerToken(request);
  const user = bearer ? await userForApiToken(db, bearer) : await currentUser();
  if (!user) throw new DomainError("UNAUTHENTICATED", "Log in to continue.");
  if (!bearer) assertSameOrigin(request);
  return user;
}

export function errorResponse(error: unknown): Response {
  if (error instanceof DomainError) {
    return Response.json({ error: error.toJSON() }, { status: error.status });
  }
  console.error("[api] unexpected error", error);
  return Response.json(
    { error: { code: "INTERNAL", message: "Something went wrong on our side. Try again." } },
    { status: 500 },
  );
}

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new DomainError("VALIDATION", "Send a JSON body.");
  }
  return parse(schema, json);
}

export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T {
  return parse(schema, Object.fromEntries(new URL(request.url).searchParams));
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
  throw new DomainError("VALIDATION", fields[0]?.message ?? "Invalid input.", { fields });
}

type RouteContext<P> = { params: Promise<P> };

export function publicRoute<P = object>(
  handler: (ctx: { db: Db; request: Request; params: P }) => Promise<unknown>,
) {
  return async (request: Request, context: RouteContext<P>): Promise<Response> => {
    try {
      const result = await handler({ db: await getDb(), request, params: await context.params });
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** Accepts a session cookie or a bearer token. The user always comes from the credential. */
export function userRoute<P = object>(
  handler: (ctx: { db: Db; user: User; request: Request; params: P }) => Promise<unknown>,
) {
  return publicRoute<P>(async ({ db, request, params }) =>
    handler({ db, user: await authenticate(db, request), request, params }),
  );
}

/** Account settings and token management need a signed-in browser, not an assistant's token. */
export function sessionRoute<P = object>(
  handler: (ctx: { db: Db; user: User; request: Request; params: P }) => Promise<unknown>,
) {
  return publicRoute<P>(async ({ db, request, params }) => {
    const user = await currentUser();
    if (!user) throw new DomainError("UNAUTHENTICATED", "Log in to continue.");
    assertSameOrigin(request);
    return handler({ db, user, request, params });
  });
}

export function requireSameOrigin(request: Request): void {
  assertSameOrigin(request);
}
