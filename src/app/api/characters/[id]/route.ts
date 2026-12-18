import { characterInputSchema } from "@/core/characters";
import { HttpError, route } from "@/server/http";
import { must, userDb } from "@/server/supabase";
// The slug is permanent because scripts refer to it.
export const PATCH = route({ body: characterInputSchema.omit({ slug: true }) }, async ({ params, body }) => { if (!must(await (await userDb()).from("characters").update(body).eq("id", params.id!).select("id"))[0]) throw new HttpError(404, "Character not found"); });
export const DELETE = route({}, async ({ params }) => { if (!must(await (await userDb()).from("characters").delete().eq("id", params.id!).select("id"))[0]) throw new HttpError(404, "Character not found"); });
