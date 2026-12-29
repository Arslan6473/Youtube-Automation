import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
/** Real Postgres (WASM) with the parts of Supabase the migrations rely on, then the actual migration files. */
export async function freshDb(opts: { before?: string } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema storage; grant usage on schema auth to authenticated, anon, service_role;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  const dir = path.resolve(import.meta.dirname, "../../supabase/migrations");
  for (const f of readdirSync(dir).sort()) if (!opts.before || f < opts.before) await db.exec(readFileSync(path.join(dir, f), "utf8"));
  await db.exec(`insert into auth.users values ('${A}','a@x.test'),('${B}','b@x.test')`);
  return Object.assign(db, { migrate: async (file: string) => { await db.exec(readFileSync(path.join(dir, file), "utf8")); } });
}
export async function as<T>(db: PGlite, role: "authenticated" | "anon" | "service_role", uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}',false)`);
  try { return await fn(); } finally { await db.exec("reset role"); }
}
