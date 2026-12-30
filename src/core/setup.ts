/** Shown when the database has not had the channels upgrade yet. */
export const CHANNELS_MIGRATION_MESSAGE = "Run supabase/migrations/20261229000000_channels.sql in the Supabase SQL editor";
/**
 * True when a Supabase error says a table is not there: PostgREST answers PGRST205 when the table is not in its schema
 * cache, Postgres answers 42P01 "relation does not exist". `table` narrows it to one table when the message names it.
 */
export function isMissingTable(e: unknown, table?: string): boolean {
  if (!e || typeof e !== "object") return false;
  const { code, message } = e as { code?: unknown; message?: unknown }, text = typeof message === "string" ? message : "";
  const missing = code === "PGRST205" || code === "42P01" || /relation "[^"]+" does not exist|Could not find the table/i.test(text);
  return missing && (!table || !text || new RegExp(`\\b(public\\.)?${table}\\b`).test(text));
}

/** Shown when the database has not had the per-channel AI keys upgrade yet. */
export const CHANNEL_AI_KEYS_MIGRATION_MESSAGE = "Run supabase/migrations/20261230000000_channel_ai_keys.sql in the Supabase SQL editor";
/**
 * True when a Supabase error says a column is not there: Postgres answers 42703 "column ... does not exist" (PostgREST passes
 * it on for a select), PostgREST answers PGRST204 when the column is not in its schema cache (inserts and updates).
 */
export function isMissingColumn(e: unknown, column: string): boolean {
  if (!e || typeof e !== "object") return false;
  const { code, message } = e as { code?: unknown; message?: unknown }, text = typeof message === "string" ? message : "";
  const missing = code === "42703" || code === "PGRST204" || /column "?[\w.]+"? does not exist|Could not find the '[^']+' column/i.test(text);
  return missing && (!text || new RegExp(`\\b${column}\\b`).test(text));
}
