import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function keyFrom(encoded: string): Buffer {
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as base64. Generate one with: openssl rand -base64 32");
  return key;
}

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

/** Short-lived signed value for the OAuth `state` parameter. */
export function signState(userId: string, nonce: string, encodedKey: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, n: nonce, e: now + 10 * 60_000 })).toString("base64url");
  return `${body}.${createHmac("sha256", keyFrom(encodedKey)).update(`oauth:${body}`).digest("base64url")}`;
}
export function verifyState(state: string, userId: string, nonce: string, encodedKey: string, now = Date.now()): boolean {
  const [body, mac] = state.split(".");
  if (!body || !mac || !safeEqual(mac, createHmac("sha256", keyFrom(encodedKey)).update(`oauth:${body}`).digest("base64url"))) return false;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.u === userId && safeEqual(String(p.n), nonce) && p.e > now; } catch { return false; }
}
