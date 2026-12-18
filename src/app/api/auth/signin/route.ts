import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, isAllowedEmail, limit } from "@/server/http";
import { userDb } from "@/server/supabase";

const schema = z.object({ mode: z.enum(["signin", "signup"]), email: z.email("Enter a valid email address"), password: z.string().min(8, "Use at least 8 characters").max(200) });
export async function POST(req: NextRequest) {
  try {
    const p = schema.safeParse(await req.json().catch(() => ({}))); if (!p.success) throw new HttpError(400, p.error.issues[0]!.message);
    const { mode, email, password } = p.data;
    await limit(`auth:${req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local"}`, 12, 600);
    if (!isAllowedEmail(email)) throw new HttpError(403, "This dashboard is private. Ask its owner to add your email address.");
    const auth = (await userDb()).auth, { data, error } = mode === "signin" ? await auth.signInWithPassword({ email, password }) : await auth.signUp({ email, password });
    if (error) throw new HttpError(400, error.message);
    return NextResponse.json({ confirm: !data.session });
  } catch (e) { return errorResponse(e, req); }
}
