import type { Language } from "./vocab";
export const ttsLanguages: Record<"kokoro" | "gemini" | "babble", readonly Language[]> = { kokoro: ["en", "hinglish"], gemini: ["en", "hinglish", "hi"], babble: ["en", "hinglish", "hi"] };
