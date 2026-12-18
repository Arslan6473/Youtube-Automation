import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { isConfigured } from "./env";
import { currentUser } from "./http";
import { ensureWorkspace } from "./services/common";
import { userDb } from "./supabase";

/** Guard used by every dashboard page. Reads go through the user's own client, so RLS is always in force. */
export const requirePage = cache(async () => {
  if (!isConfigured()) redirect("/setup");
  const user = await currentUser(); if (!user) redirect("/login");
  await ensureWorkspace(user.id);
  return { user, db: await userDb() };
});
