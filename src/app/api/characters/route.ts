import { characterInputSchema } from "@/core/characters";
import { HttpError, route } from "@/server/http";
import { isDuplicate, must, userDb } from "@/server/supabase";
export const POST = route({ body: characterInputSchema, rate: [60, 600] }, async ({ body, actor }) => {
  try { return { id: must(await (await userDb()).from("characters").insert({ ...body, user_id: actor.userId }).select("id").single()).id }; }
  catch (e) { if (isDuplicate(e)) throw new HttpError(409, `You already have a character with the ID "${body.slug}"`); throw e; }
});
