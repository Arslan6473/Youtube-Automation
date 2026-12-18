import { PRESET_CHARACTERS } from "@/core/characters";
import type { StoryRequest } from "@/core/prompt";
export const request = (o: Partial<StoryRequest> = {}): StoryRequest => ({ category: "office", language: "en", durationSec: 40, cast: PRESET_CHARACTERS, recent: [], seed: 3, ...o });
