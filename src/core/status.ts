export const EPISODE_STATUSES = ["pending", "generating", "ready_to_render", "rendering", "awaiting_approval", "uploading", "published", "failed", "rejected"] as const;
export type EpisodeStatus = (typeof EPISODE_STATUSES)[number];
export const STATUS_LABELS: Record<EpisodeStatus, string> = {
  pending: "Pending", generating: "Generating", ready_to_render: "Ready to render", rendering: "Rendering", awaiting_approval: "Awaiting approval",
  uploading: "Uploading", published: "Published", failed: "Failed", rejected: "Rejected",
};
export const STAGES = ["story", "scenes", "audio", "render", "validation", "upload"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = { story: "Story", scenes: "Scenes", audio: "Audio", render: "Render", validation: "Validation", upload: "Upload" };

const NEXT: Record<EpisodeStatus, EpisodeStatus[]> = {
  pending: ["generating", "failed"],
  generating: ["ready_to_render", "failed"],
  ready_to_render: ["rendering", "failed", "generating", "rejected"],
  rendering: ["awaiting_approval", "ready_to_render", "failed"],
  awaiting_approval: ["uploading", "rejected", "ready_to_render"],
  uploading: ["published", "failed", "awaiting_approval"],
  published: [],
  failed: ["generating", "ready_to_render", "uploading", "awaiting_approval", "rejected"],
  rejected: ["ready_to_render", "awaiting_approval"],
};
export const canTransition = (from: EpisodeStatus, to: EpisodeStatus) => NEXT[from].includes(to);
