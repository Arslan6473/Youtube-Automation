import type { ChannelKind } from "@/core/channels";
import type { Appearance, CastMember, VoiceProfile } from "@/core/characters";
import type { VideoMetadata } from "@/core/metadata";
import type { EpisodeStatus, Stage } from "@/core/status";
import type { Scene, Story } from "@/core/story";
import type { VideoReport } from "@/core/validate-video";
import type { Language } from "@/core/vocab";
import type { TtsProviderId } from "@/engine/audio/tts/types";

type Stamps = { created_at: string; updated_at: string };
type Owned = { id: string; user_id: string };
/** Row, plus the columns an insert must supply. Everything else has a database default. */
type Table<Row, Required extends keyof Row, Rel extends unknown[] = []> = { Row: Row; Insert: Pick<Row, Required> & Partial<Row>; Update: Partial<Row>; Relationships: Rel };
/** Lets a select embed the episode (`episodes!inner(...)`), which is how upload jobs are filtered by channel. */
type ToEpisode = [{ foreignKeyName: "publishing_jobs_episode_id_fkey"; columns: ["episode_id"]; isOneToOne: false; referencedRelation: "episodes"; referencedColumns: ["id"] }];

export type StoryHead = Omit<Story, "scenes">;
export type Privacy = "private" | "unlisted" | "public";
export type AiKind = "gemini" | "groq" | "openrouter" | "openai_compatible" | "mock";

export type CharacterRow = Owned & Stamps & { slug: string; name: string; personality: string; description: string; appearance: Appearance; voice: VoiceProfile; active: boolean };
export type EpisodeRow = Owned & Stamps & {
  channel_id: string; status: EpisodeStatus; failed_stage: Stage | null; error: string | null; origin: "manual" | "scheduled"; slot_date: string | null; publish_at: string | null;
  category: string; language: Language; duration_sec: number; premise: string | null; requested_characters: string[]; title: string | null; summary: string | null;
  story: StoryHead | null; cast_snapshot: CastMember[] | null; metadata: VideoMetadata | null; ai_provider: string | null; seed: number;
  video_path: string | null; thumbnail_path: string | null; video_report: VideoReport | null; rendered_at: string | null; approved_at: string | null;
};
export type SceneRow = Owned & Stamps & { episode_id: string; idx: number; background: string; description: string; data: Scene };
export type AssetRow = Owned & { episode_id: string; kind: "video" | "thumbnail"; path: string; mime: string; size_bytes: number; deleted_at: string | null; created_at: string };
export type AudioRow = Owned & Stamps & { episode_id: string; beat_id: string; source: "generated" | "recorded"; provider: string | null; fingerprint: string; duration_sec: number; path: string };
export type AiProviderRow = Owned & Stamps & { /** Null: shared by every channel. */ channel_id: string | null; kind: AiKind; label: string; base_url: string | null; model: string; priority: number; enabled: boolean; has_key: boolean; last_test_at: string | null; last_test_ok: boolean | null; last_test_message: string | null };
export type YoutubeAccountRow = Owned & Stamps & { channel_id: string; youtube_channel_id: string; channel_title: string; thumbnail_url: string | null; status: "connected" | "reauth_required"; public_enabled: boolean };
export type PublishingJobRow = Owned & Stamps & { episode_id: string; status: "queued" | "uploading" | "published" | "failed"; privacy: Privacy; publish_at: string | null; bytes_total: number | null; bytes_sent: number; attempts: number; lease_until: string | null; error: string | null; youtube_video_id: string | null; youtube_url: string | null; actual_privacy: string | null; youtube_status: string | null; published_at: string | null };
export type GenerationJobRow = Owned & Stamps & { episode_id: string; kind: "story" | "render"; status: "queued" | "running" | "succeeded" | "failed"; stage: string | null; progress: number; note: string | null; attempts: number; max_attempts: number; runner: string | null; lease_token: string | null; lease_until: string | null; error: string | null };
export type ChannelRow = Owned & Stamps & { name: string; kind: ChannelKind; google_client_id: string | null; enabled: boolean; mode: "approval" | "automatic"; publish_time: string; timezone: string; category: string; language: Language; duration_sec: number; character_slugs: string[]; tts_provider: TtsProviderId; privacy: Privacy; made_for_kids: boolean; subtitles: boolean; voice_volume: number; music_volume: number; sfx_volume: number; retention_days: number; last_run_at: string | null; last_run_result: string | null };
export type LogRow = Owned & { episode_id: string | null; stage: string | null; level: "info" | "warn" | "error"; message: string; created_at: string };
export type SecretKind = "youtube_refresh_token" | "ai_api_key" | "upload_session" | "google_client_secret";
export type WorkerRow = { id: string; name: string; healthy: boolean; detail: string; last_seen_at: string };

export type Database = {
  public: {
    Tables: {
      profiles: Table<Stamps & { id: string; display_name: string | null; seeded_at: string | null }, "id">;
      characters: Table<CharacterRow, "user_id" | "slug" | "name" | "personality" | "description" | "appearance" | "voice">;
      episodes: Table<EpisodeRow, "user_id" | "channel_id" | "category" | "language" | "duration_sec">;
      episode_scenes: Table<SceneRow, "user_id" | "episode_id" | "idx" | "background" | "description" | "data">;
      generated_assets: Table<AssetRow, "user_id" | "episode_id" | "kind" | "path" | "mime">;
      audio_assets: Table<AudioRow, "user_id" | "episode_id" | "beat_id" | "source" | "fingerprint" | "duration_sec" | "path">;
      ai_providers: Table<AiProviderRow, "user_id" | "kind" | "label" | "model">;
      youtube_accounts: Table<YoutubeAccountRow, "user_id" | "channel_id" | "youtube_channel_id" | "channel_title">;
      publishing_jobs: Table<PublishingJobRow, "user_id" | "episode_id", ToEpisode>;
      generation_jobs: Table<GenerationJobRow, "user_id" | "episode_id" | "kind">;
      channels: Table<ChannelRow, "user_id">;
      generation_logs: Table<LogRow, "user_id" | "message">;
      user_secrets: Table<Owned & Stamps & { kind: SecretKind; ref: string; ciphertext: string }, "user_id" | "kind" | "ciphertext">;
      worker_status: Table<WorkerRow, "name" | "healthy" | "detail">;
    };
    Views: Record<string, never>;
    Functions: {
      claim_render_job: { Args: { p_runner: string; p_user?: string | null; p_episode?: string | null; p_lease_seconds?: number }; Returns: GenerationJobRow[] };
      claim_publishing_job: { Args: { p_id: string; p_lease_seconds?: number }; Returns: PublishingJobRow[] };
      sweep_stale_jobs: { Args: Record<string, never>; Returns: number };
      hit_rate_limit: { Args: { p_key: string; p_limit: number; p_window_seconds: number }; Returns: boolean };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
