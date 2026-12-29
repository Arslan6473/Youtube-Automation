import "server-only";
import { decrypt, encrypt } from "./crypto";
import type { SecretKind } from "./db/types";
import { env } from "./env";
import { adminDb, must, ok } from "./supabase";

/** The row exists but cannot be decrypted, normally because TOKEN_ENCRYPTION_KEY was changed. */
export class SecretUnreadable extends Error { constructor() { super("A saved credential can no longer be read, usually because TOKEN_ENCRYPTION_KEY changed. Enter it again."); this.name = "SecretUnreadable"; } }

const context = (userId: string, kind: SecretKind, ref: string) => `${userId}:${kind}:${ref}`;
export async function putSecret(userId: string, kind: SecretKind, value: string, ref = "") {
  ok(await adminDb().from("user_secrets").upsert({ user_id: userId, kind, ref, ciphertext: encrypt(value, context(userId, kind, ref), env.encryptionKey()) }, { onConflict: "user_id,kind,ref" }));
}
/** Saves the secret only when the ref has no row yet; an existing secret is left as it is. */
export async function addSecret(userId: string, kind: SecretKind, value: string, ref = "") {
  ok(await adminDb().from("user_secrets").upsert({ user_id: userId, kind, ref, ciphertext: encrypt(value, context(userId, kind, ref), env.encryptionKey()) }, { onConflict: "user_id,kind,ref", ignoreDuplicates: true }));
}
export async function getSecret(userId: string, kind: SecretKind, ref = ""): Promise<string | null> {
  const row = must(await adminDb().from("user_secrets").select("ciphertext").eq("user_id", userId).eq("kind", kind).eq("ref", ref).limit(1))[0];
  if (!row) return null;
  const key = env.encryptionKey();
  try { return decrypt(row.ciphertext, context(userId, kind, ref), key); } catch { throw new SecretUnreadable(); }
}
export async function dropSecret(userId: string, kind: SecretKind, ref = "") { ok(await adminDb().from("user_secrets").delete().eq("user_id", userId).eq("kind", kind).eq("ref", ref)); }
