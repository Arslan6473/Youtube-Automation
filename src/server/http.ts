import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { bearerMatches } from "./crypto";
import { env } from "./env";
import { adminDb, must, userDb } from "./supabase";

/** `extra` adds machine-readable fields to the JSON error body, such as a reason the browser acts on. */
export class HttpError extends Error { constructor(public status: number, message: string, public extra?: Record<string, string>) { super(message); this.name = "HttpError"; } }
export type Actor = { kind: "user"; userId: string; email: string } | { kind: "worker" };

export const isAllowedEmail = (email: string | undefined) => { const list = env.allowedEmails(); return list.length === 0 || (!!email && list.includes(email.toLowerCase())); };

export async function currentUser(): Promise<{ id: string; email: string } | null> {
  const { data } = await (await userDb()).auth.getUser();
  return data.user && isAllowedEmail(data.user.email) ? { id: data.user.id, email: data.user.email ?? "" } : null;
}

/** Cookie-authenticated writes must come from our own pages. */
function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin"), host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let from: string | null = null;
  try { from = origin && new URL(origin).host; } catch {}
  if (!from || from !== host) throw new HttpError(403, "Cross-site request blocked");
}

export async function limit(key: string, max: number, windowSec: number) {
  if (!must(await adminDb().rpc("hit_rate_limit", { p_key: key, p_limit: max, p_window_seconds: windowSec }) as { data: boolean; error: null }) ) throw new HttpError(429, "Too many requests. Wait a moment and try again.");
}

type Ctx<P> = { params: Promise<P> };
type Opts<S extends z.ZodType | undefined> = { body?: S; allow?: ("user" | "worker")[]; rate?: [max: number, windowSec: number] };
type Args<S, P, A> = { req: NextRequest; params: P; body: S extends z.ZodType ? z.output<S> : undefined; actor: A };

/** Wraps a route handler with authentication, origin checks, validation, rate limiting and safe error messages. */
export function route<S extends z.ZodType | undefined = undefined, P = Record<string, string>, O extends Opts<S> = Opts<S>>(
  opts: O & { body?: S },
  fn: (a: Args<S, P, O["allow"] extends ("user" | "worker")[] ? Actor : Extract<Actor, { kind: "user" }>>) => Promise<unknown>,
) {
  return async (req: NextRequest, ctx: Ctx<P>): Promise<Response> => {
    try {
      const allow = opts.allow ?? ["user"], auth = req.headers.get("authorization");
      let actor: Actor | null = null;
      if (auth) { if (allow.includes("worker") && bearerMatches(auth, env.workerSecret())) actor = { kind: "worker" }; }
      else if (allow.includes("user")) { assertSameOrigin(req); const u = await currentUser(); if (u) actor = { kind: "user", userId: u.id, email: u.email }; }
      if (!actor) throw new HttpError(401, "Sign in to continue");
      if (opts.rate && actor.kind === "user") await limit(`${actor.userId}:${req.method}:${new URL(req.url).pathname.replace(/[0-9a-f-]{36}/g, ":id")}`, opts.rate[0], opts.rate[1]);
      let body: unknown;
      if (opts.body) {
        const parsed = opts.body.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) { const i = parsed.error.issues[0]!; throw new HttpError(400, `${i.path.join(".") || "Request"}: ${i.message}`); }
        body = parsed.data;
      }
      const out = await fn({ req, params: await ctx.params, body, actor } as never);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) { return errorResponse(e, req); }
  };
}

export function errorResponse(e: unknown, req: NextRequest): Response {
  if (e instanceof HttpError) return NextResponse.json({ ...e.extra, error: e.message }, { status: e.status });
  if ((e as Error)?.name === "ConfigError") { console.error(`[config] ${(e as Error).message}`); return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
  console.error(`[api] ${req.method} ${new URL(req.url).pathname}`, e);
  return NextResponse.json({ error: env.isProduction() ? "Something went wrong on the server. The details are in the server log." : String((e as Error)?.message ?? e) }, { status: 500 });
}
export const uuid = z.uuid();
