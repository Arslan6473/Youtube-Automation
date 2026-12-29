export const CHANNEL_KINDS = ["comedy", "tech", "city", "trending"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];
export const CHANNEL_KIND_LABELS: Record<ChannelKind, string> = { comedy: "Comedy cartoons", tech: "Tech explained", city: "City explorer", trending: "Trending topics" };
/** Kinds whose daily story writer exists. The others can be set up but do not produce episodes yet. */
export const BUILT_KINDS: readonly ChannelKind[] = ["comedy"];
export const MAX_CHANNELS = 6;

/** The wanted channel when it is in the list (so another user's or a deleted id is ignored), else the first, else null. */
export function pickChannel<T extends { id: string }>(list: T[], wanted: string | undefined): T | null { return list.find((c) => c.id === wanted) ?? list[0] ?? null; }

export type SecretSlot = { get(ref: string): Promise<string | null>; put(ref: string, value: string): Promise<void>; drop(ref: string): Promise<void> };
/**
 * Reads a per-channel secret. Before channels, the one secret was saved under ref '' and its encryption is bound to that ref,
 * so SQL cannot rename it: the first read decrypts it, saves it again under the channel id and removes the old row.
 * Only the channel that owned it before channels (`ownsLegacy`) may take it; any other channel gets null and leaves it alone.
 */
export async function readOrAdopt(slot: SecretSlot, channelId: string, ownsLegacy: boolean): Promise<string | null> {
  const own = await slot.get(channelId); if (own !== null || !ownsLegacy) return own;
  const old = await slot.get(""); if (old === null) return slot.get(channelId); // another request may have just moved it
  await slot.put(channelId, old); await slot.drop("");
  return old;
}
