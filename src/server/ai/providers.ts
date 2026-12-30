import type { ExplainerRequest } from "@/core/explainer";
import { mockExplainer, mockStory } from "@/core/mock-stories";
import type { StoryRequest } from "@/core/prompt";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export interface AiProvider { label: string; /** `request` is only read by the mock writer. */ complete(messages: ChatMessage[], request: StoryRequest | ExplainerRequest | null, signal?: AbortSignal): Promise<string> }

export class AiError extends Error {
  constructor(message: string, public status: number, public retryAfterSec: number | null = null) { super(message); this.name = "AiError"; }
}

export const AI_PRESETS = {
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-flash-latest", backupModel: "gemini-3.5-flash-lite", keyUrl: "https://aistudio.google.com/apikey", extra: {} },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", keyUrl: "https://console.groq.com/keys", extra: { max_tokens: 4200, reasoning_effort: "low" } },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openrouter/free", keyUrl: "https://openrouter.ai/keys", extra: {} },
} as const;

type Config = { label: string; baseUrl: string; model: string; apiKey: string | null; extra?: Record<string, unknown> };

/** One adapter for every service that speaks the OpenAI chat format: Gemini, Groq, OpenRouter, Ollama, LM Studio and others. */
export function chatProvider(c: Config, fetcher: typeof fetch = fetch): AiProvider {
  return {
    label: `${c.label} (${c.model})`,
    async complete(messages, _request, signal) {
      let res: Response;
      try {
        res = await fetcher(`${c.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST", signal, redirect: "error",
          headers: { "content-type": "application/json", ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) },
          body: JSON.stringify({ model: c.model, messages, temperature: 1, response_format: { type: "json_object" }, ...c.extra }),
        });
      } catch (e) { throw new AiError(`${c.label} could not be reached: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`, 0); }
      const raw = await res.text();
      if (!res.ok) {
        let detail = raw.slice(0, 300);
        try { const j = JSON.parse(raw), err = Array.isArray(j) ? j[0]?.error : j.error; detail = (typeof err === "string" ? err : err?.message) ?? detail; } catch {}
        const hint = res.status === 401 || res.status === 403 ? "The API key was rejected. " : res.status === 429 ? "The free-tier limit was reached. " : res.status === 404 ? "The model was not found. " : "";
        throw new AiError(`${c.label}: ${hint}${detail.slice(0, 300)}`, res.status, Number(res.headers.get("retry-after")) || null);
      }
      let content: unknown;
      try { content = JSON.parse(raw).choices?.[0]?.message?.content; } catch { throw new AiError(`${c.label} returned a response that is not JSON`, 502); }
      if (typeof content !== "string" || !content.trim()) throw new AiError(`${c.label} returned an empty response`, 502);
      return content;
    },
  };
}

/** Development only. The registry refuses to build this in production. */
export const mockProvider: AiProvider = { label: "Mock writer (development)", async complete(_m, request) { return !request ? '{"ok":true}' : JSON.stringify("topic" in request ? mockExplainer(request) : mockStory(request)); } };

/** Custom endpoints are user input that the server will call, so private addresses are refused in production. */
export function checkBaseUrl(value: string, production: boolean): string | null {
  let u: URL; try { u = new URL(value); } catch { return "Enter a full URL, such as https://example.com/v1"; }
  if (u.username || u.password) return "Put the key in the API key field, not in the URL";
  if (!production) return /^https?:$/.test(u.protocol) ? null : "Use http or https";
  if (u.protocol !== "https:") return "Use an https URL";
  const h = u.hostname.toLowerCase();
  if (h.startsWith("[") || /^[\d.]+$/.test(h) || h === "localhost" || !h.includes(".") || /\.(local|internal|localhost|lan|home|arpa)$/.test(h)) return "Private and IP-address hosts are not allowed";
  return null;
}
