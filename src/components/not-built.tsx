import { CHANNEL_KIND_LABELS, NOT_BUILT_NOTICE, type ChannelKind } from "@/core/channels";
import { Notice } from "./ui";

/** Shown on the Generate and Automation pages for a channel whose format is not built yet. */
export function NotBuilt({ kind, where }: { kind: ChannelKind; where: "generate" | "automation" }) {
  return <Notice><strong>{NOT_BUILT_NOTICE}.</strong> This channel is set up for {CHANNEL_KIND_LABELS[kind]}, which is not built yet, so it makes no episodes for now. {where === "generate" ? "To make comedy episodes on it today, change its kind on the Automation page." : "You can already connect its YouTube channel and add its own AI keys. To make comedy episodes on it today, change its kind below."}</Notice>;
}
