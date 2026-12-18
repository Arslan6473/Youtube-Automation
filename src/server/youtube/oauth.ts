/** Google OAuth 2.0 web-server flow. Pure functions over fetch, so the protocol is testable without Google. */
export const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
export type GoogleConfig = { clientId: string; clientSecret: string; redirectUri: string; base?: string | null; fetcher?: typeof fetch };
const tokenUrl = (c: GoogleConfig) => `${c.base ?? "https://oauth2.googleapis.com"}/token`;

export class GoogleAuthError extends Error { constructor(m: string, public reconnect: boolean) { super(m); this.name = "GoogleAuthError"; } }

export function consentUrl(c: GoogleConfig, state: string): string {
  const u = new URL(`${c.base ?? "https://accounts.google.com"}/o/oauth2/v2/auth`);
  // access_type=offline with prompt=consent is what makes Google return a refresh token every time.
  u.search = new URLSearchParams({ client_id: c.clientId, redirect_uri: c.redirectUri, response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", state }).toString();
  return u.toString();
}

async function token(c: GoogleConfig, params: Record<string, string>) {
  const res = await (c.fetcher ?? fetch)(tokenUrl(c), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }) });
  const data = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (res.ok) return data;
  if (data.error === "invalid_grant") throw new GoogleAuthError("Google no longer accepts this connection. Reconnect your YouTube channel.", true);
  throw new GoogleAuthError(`Google sign-in failed: ${data.error_description ?? data.error ?? res.status}`, false);
}

export async function exchangeCode(c: GoogleConfig, code: string): Promise<{ accessToken: string; refreshToken: string }> {
  const t = await token(c, { grant_type: "authorization_code", code, redirect_uri: c.redirectUri });
  const granted = (t.scope ?? "").split(" ");
  if (!SCOPES.every((s) => granted.includes(s))) throw new GoogleAuthError("Both YouTube permissions are needed. Connect again and leave both boxes ticked.", true);
  if (!t.refresh_token) throw new GoogleAuthError("Google did not return a refresh token. Remove this app at myaccount.google.com/permissions, then connect again.", true);
  return { accessToken: t.access_token!, refreshToken: t.refresh_token };
}
export async function refreshAccessToken(c: GoogleConfig, refreshToken: string): Promise<string> { return (await token(c, { grant_type: "refresh_token", refresh_token: refreshToken })).access_token!; }
export async function revokeToken(c: GoogleConfig, refreshToken: string): Promise<void> {
  await (c.fetcher ?? fetch)(`${c.base ?? "https://oauth2.googleapis.com"}/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refreshToken }) }).catch(() => {});
}
