import { route } from "@/server/http";
import { userDb } from "@/server/supabase";
export const POST = route({}, async () => { await (await userDb()).auth.signOut(); });
