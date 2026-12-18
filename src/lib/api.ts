/** Browser-side API client. The unattended worker sets a bearer token; people use their session cookie. */
let bearer: string | null = null;
export const setBearer = (t: string | null) => { bearer = t; };

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); this.name = "ApiError"; } }

export function apiFetch(url: string, body?: unknown, method = "POST"): Promise<Response> {
  return fetch(url, {
    method: body === undefined && method === "POST" ? "POST" : method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function api<T = unknown>(url: string, body?: unknown, method = "POST"): Promise<T> {
  let res: Response;
  try { res = await apiFetch(url, body, method); } catch { throw new ApiError("Could not reach the server. Check your connection and try again.", 0); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? `Request failed (${res.status})`, res.status);
  return data as T;
}
