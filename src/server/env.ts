import "server-only";
import { ConfigError, isValidKey } from "./crypto";

const read = (...names: string[]) => { for (const n of names) { const v = process.env[n]?.trim(); if (v) return v; } return undefined; };
const need = (label: string, ...names: string[]) => { const v = read(...names); if (!v) throw new ConfigError(`Missing environment variable ${label}. See .env.example.`); return v; };

/** Read lazily so `next build` works without secrets and each feature reports exactly what it lacks. */
export const env = {
  supabaseUrl: () => need("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"),
  supabasePublicKey: () => need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseSecretKey: () => need("SUPABASE_SECRET_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"),
  appUrl: () => (read("APP_URL") ?? (read("VERCEL_PROJECT_PRODUCTION_URL") ? `https://${read("VERCEL_PROJECT_PRODUCTION_URL")}` : "http://localhost:3000")).replace(/\/$/, ""),
  encryptionKey: () => need("TOKEN_ENCRYPTION_KEY", "TOKEN_ENCRYPTION_KEY"),
  cronSecret: () => read("CRON_SECRET"),
  workerSecret: () => read("WORKER_SECRET"),
  googleClientId: () => need("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID"),
  googleClientSecret: () => need("GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET"),
  allowedEmails: () => (read("ALLOWED_EMAILS") ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean),
  aiKey: (kind: "gemini" | "groq" | "openrouter") => read({ gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY", openrouter: "OPENROUTER_API_KEY" }[kind]),
  github: () => { const repo = read("GITHUB_REPO"), token = read("GITHUB_DISPATCH_TOKEN"); return repo && token ? { repo, token } : null; },
  /** Google endpoints can be redirected to a local stand-in by the end-to-end test. */
  googleApi: () => read("TEST_GOOGLE_BASE_URL") ?? null,
  isProduction: () => process.env.NODE_ENV === "production",
};

export const isConfigured = () => Boolean(read("NEXT_PUBLIC_SUPABASE_URL") && read("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY") && read("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"));
export const featureStatus = () => ({
  encryption: isValidKey(read("TOKEN_ENCRYPTION_KEY")), google: Boolean(read("GOOGLE_CLIENT_ID") && read("GOOGLE_CLIENT_SECRET")), cron: Boolean(read("CRON_SECRET")),
  worker: Boolean(read("WORKER_SECRET")), dispatch: Boolean(read("GITHUB_REPO") && read("GITHUB_DISPATCH_TOKEN")), allowlist: Boolean(read("ALLOWED_EMAILS")),
});
