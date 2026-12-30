export const CHANNEL_KINDS = ["comedy", "tech", "city", "trending"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];
export const CHANNEL_KIND_LABELS: Record<ChannelKind, string> = { comedy: "Comedy cartoons", tech: "Tech explained", city: "City explorer", trending: "Trending topics" };
/** Kinds whose daily story writer exists. The others can be set up but do not produce episodes yet. */
export const BUILT_KINDS: readonly ChannelKind[] = ["comedy", "tech"];
export const MAX_CHANNELS = 6;
/** Shown for a channel whose kind has no story writer yet. */
export const NOT_BUILT_NOTICE = "Daily videos start when this format is ready";
export const isBuilt = (kind: string) => (BUILT_KINDS as readonly string[]).includes(kind);

type Ranked = { channel_id: string | null; enabled: boolean; priority: number; created_at: string };
/**
 * The AI providers a channel uses, in the order they are tried: the channel's own first, then the ones shared by every
 * channel, each by priority. Other channels' providers are left out, and so are switched-off ones unless `keepDisabled`
 * (then they come last). A null channel gets only the shared ones.
 */
export function orderForChannel<T extends Ranked>(rows: T[], channelId: string | null, o: { keepDisabled?: boolean } = {}): T[] {
  const rank = (r: T) => (r.enabled ? 0 : 2) + (r.channel_id === null ? 1 : 0);
  return rows.filter((r) => (r.channel_id === null || r.channel_id === channelId) && (r.enabled || o.keepDisabled)).sort((a, b) => rank(a) - rank(b) || a.priority - b.priority || a.created_at.localeCompare(b.created_at));
}

/** The wanted channel when it is in the list (so another user's or a deleted id is ignored), else the first, else null. */
export function pickChannel<T extends { id: string }>(list: T[], wanted: string | undefined): T | null { return list.find((c) => c.id === wanted) ?? list[0] ?? null; }

/** `put` saves only when the ref has no row yet: it never replaces an existing secret. */
export type SecretSlot = { get(ref: string): Promise<string | null>; put(ref: string, value: string): Promise<void>; drop(ref: string): Promise<void> };
/**
 * Reads a per-channel secret. Before channels, the one secret was saved under ref '' and its encryption is bound to that ref,
 * so SQL cannot rename it: the first read decrypts it, saves it again under the channel id and removes the old row.
 * Only the channel that owned it before channels (`ownsLegacy`) may take it; any other channel gets null and leaves it alone.
 * A token saved meanwhile (a reconnect) always wins: it is checked again right before the copy, and the copy never overwrites a row.
 */
export async function readOrAdopt(slot: SecretSlot, channelId: string, ownsLegacy: boolean): Promise<string | null> {
  const own = await slot.get(channelId); if (own !== null || !ownsLegacy) return own;
  const old = await slot.get(""); if (old === null) return slot.get(channelId); // another request may have just moved it
  const fresh = await slot.get(channelId); if (fresh !== null) return fresh; // a reconnect saved a new token since the first read
  await slot.put(channelId, old); await slot.drop("");
  return (await slot.get(channelId)) ?? old; // a token saved between the check and the copy is kept, and is the one to use
}
