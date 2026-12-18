import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "./db/types";
import { env } from "./env";

export type Db = SupabaseClient<Database>;
export const BUCKET = "media";

/** Acts as the signed-in user. Row Level Security applies. */
export async function userDb(): Promise<Db> {
  const jar = await cookies();
  return createServerClient<Database>(env.supabaseUrl(), env.supabasePublicKey(), {
    cookies: {
      getAll: () => jar.getAll(),
      // Server Components cannot set cookies; the proxy refreshes the session instead.
      setAll: (list) => { try { list.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch {} },
    },
  }) as unknown as Db;
}

let admin: Db | null = null;
/** Bypasses RLS. Every caller must filter by a user id it has already verified. */
export const adminDb = (): Db => (admin ??= createClient<Database>(env.supabaseUrl(), env.supabaseSecretKey(), { auth: { persistSession: false, autoRefreshToken: false } }));

export class DbError extends Error { constructor(m: string, public code?: string) { super(m); this.name = "DbError"; } }
/** Unwraps a Supabase result or throws. */
export function must<T>(r: { data: T; error: { message: string; code?: string } | null }): NonNullable<T> {
  if (r.error) throw new DbError(r.error.message, r.error.code);
  return r.data as NonNullable<T>;
}
export function ok(r: { error: { message: string; code?: string } | null }): void { if (r.error) throw new DbError(r.error.message, r.error.code); }
export const isDuplicate = (e: unknown) => e instanceof DbError && e.code === "23505";
