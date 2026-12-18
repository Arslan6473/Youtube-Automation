import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Keeps the Supabase session cookie fresh. Pages and API routes do their own authorisation. */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response = NextResponse.next({ request });
  if (!url || !key) return response;
  const supabase = createServerClient(url, key, { cookies: {
    getAll: () => request.cookies.getAll(),
    setAll: (list) => { list.forEach(({ name, value }) => request.cookies.set(name, value)); response = NextResponse.next({ request }); list.forEach(({ name, value, options }) => response.cookies.set(name, value, options)); },
  } });
  await supabase.auth.getUser();
  return response;
}
export const config = { matcher: ["/((?!_next/|api/cron|api/worker|worker|vendor/|fonts/|.*\\.(?:svg|png|ico|woff2|js)$).*)"] };
