import { buildRepairPrompt, buildStoryPrompt, type StoryRequest } from "@/core/prompt";
import { findRepeat, parseStory, StoryError, type Story } from "@/core/story";
import { AiError, type AiProvider, type ChatMessage } from "./providers";

export type WriteOptions = { request: StoryRequest; providers: AiProvider[]; log?: (level: "info" | "warn", message: string) => void | Promise<void>; deadline?: number; attemptsPerProvider?: number; sleep?: (ms: number) => Promise<void> };

/**
 * Asks providers in priority order for a story. Invalid JSON goes back with the exact errors, ideas that resemble
 * earlier episodes are refused, and a provider that is down or out of quota hands over to the next one.
 */
export async function writeStory({ request, providers, log, deadline = Date.now() + 240_000, attemptsPerProvider = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: WriteOptions): Promise<{ story: Story; provider: string }> {
  if (!providers.length) throw new Error("No AI provider is set up. Add a free Gemini or Groq key on the AI Providers page.");
  const { system, user } = buildStoryPrompt(request), failures: string[] = [], names = request.cast.map((c) => c.name);
  for (const p of providers) {
    const base: ChatMessage[] = [{ role: "system", content: system }, { role: "user", content: user }];
    let messages = base;
    for (let i = 1; i <= attemptsPerProvider; i++) {
      const left = deadline - Date.now();
      if (left < 5_000) throw new Error(`Ran out of time writing the story. ${failures.at(-1) ?? ""}`.trim());
      try {
        const raw = await p.complete(messages, request, AbortSignal.timeout(Math.min(110_000, left)));
        try {
          const story = parseStory(raw, request.cast);
          story.category = request.category; story.language = request.language; story.durationSec = request.durationSec;
          const repeat = findRepeat(story, request.recent, names);
          if (!repeat) return { story, provider: p.label };
          await log?.("warn", `"${story.title}" is too close to "${repeat.title}". Asking for a new idea.`);
          failures.push(`${p.label}: repeated an earlier idea`);
          messages = [...base, { role: "user", content: `Your idea "${story.title}" repeats "${repeat.title}". Invent a completely different premise, setting and punchline.` }];
        } catch (e) {
          if (!(e instanceof StoryError)) throw e;
          await log?.("warn", `${p.label} draft ${i} rejected: ${e.issues.slice(0, 3).map((x) => x.message).join("; ")}`);
          failures.push(`${p.label}: ${e.issues[0]!.message}`);
          messages = [...base, { role: "assistant", content: raw }, { role: "user", content: buildRepairPrompt(e.issues) }];
        }
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        failures.push(e.message); await log?.("warn", e.message);
        const wait = (e.retryAfterSec ?? (e.status >= 500 || e.status === 0 ? 2 * i : Infinity)) * 1000;
        if (i < attemptsPerProvider && (e.status === 429 || e.status >= 500 || e.status === 0) && wait <= 30_000 && Date.now() + wait < deadline) { await sleep(wait); continue; }
        break; // bad key, missing model or exhausted quota: the next provider may still work
      }
    }
  }
  throw new Error(`No provider produced a usable story. ${[...new Set(failures)].slice(-3).join(" | ")}`);
}
