import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** A setup mistake the owner can fix. Its message is shown in the app, because it contains no secret. */
export class ConfigError extends Error { override name = "ConfigError"; }

/** Accepts 32 bytes as base64 (openssl rand -base64 32) or as 64 hex characters (openssl rand -hex 32). */
function keyFrom(encoded: string): Buffer {
  const v = encoded.trim(), key = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  if (key.length !== 32) throw new ConfigError("TOKEN_ENCRYPTION_KEY is not a valid key. In Vercel, set it to the output of: openssl rand -base64 32 (one line, no spaces), then redeploy.");
  return key;
}
export const isValidKey = (encoded: string | undefined) => { if (!encoded) return false; try { keyFrom(encoded); return true; } catch { return false; } };

/** AES-256-GCM. `context` is authenticated, so a ciphertext copied to another user or purpose will not decrypt. */
export function encrypt(plain: string, context: string, encodedKey: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyFrom(encodedKey), iv);
  c.setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decrypt(value: string, context: string, encodedKey: string): string {
  const [v, iv, tag, body] = value.split(".");
  if (v !== "v1" || !iv || !tag || body === undefined) throw new Error("Unrecognised ciphertext");
  const d = createDecipheriv("aes-256-gcm", keyFrom(encodedKey), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAAD(Buffer.from(context)); d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}

const digest = (s: string) => createHash("sha256").update(s).digest();
export const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
export const bearerMatches = (header: string | null, secret: string | undefined) => Boolean(secret && secret.length >= 16 && header && safeEqual(header, `Bearer ${secret}`));

/** Short-lived signed value for the OAuth `state` parameter. It carries the channel being connected, so the callback never trusts a cookie for that. */
export function signState(userId: string, channelId: string, nonce: string, encodedKey: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, c: channelId, n: nonce, e: now + 10 * 60_000 })).toString("base64url");
  return `${body}.${createHmac("sha256", keyFrom(encodedKey)).update(`oauth:${body}`).digest("base64url")}`;
}
/** The channel id that was signed, or null when the state is forged, for another user or browser, or expired. */
export function verifyState(state: string, userId: string, nonce: string, encodedKey: string, now = Date.now()): string | null {
  const [body, mac] = state.split(".");
  if (!body || !mac || !safeEqual(mac, createHmac("sha256", keyFrom(encodedKey)).update(`oauth:${body}`).digest("base64url"))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.u === userId && typeof p.c === "string" && safeEqual(String(p.n), nonce) && p.e > now ? p.c : null; } catch { return null; }
}
