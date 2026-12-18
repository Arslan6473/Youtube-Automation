import { NextResponse, type NextRequest } from "next/server";
import { bearerMatches } from "@/server/crypto";
import { env } from "@/server/env";
import { errorResponse } from "@/server/http";
import { dispatchWorker, runDaily } from "@/server/services/automation";

export const maxDuration = 300;
/** Vercel Cron sends CRON_SECRET as a bearer token. Without a configured secret the endpoint stays closed. */
export async function GET(req: NextRequest) {
  if (!bearerMatches(req.headers.get("authorization"), env.cronSecret())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { const r = await runDaily(); return NextResponse.json({ ...r, renderer: r.created ? (await dispatchWorker()).message : undefined }); } catch (e) { return errorResponse(e, req); }
}
