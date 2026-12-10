import type { Env } from "./types.ts";

export const LAB_AUTH_COOKIE = "lab_auth";

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

/** Accept Authorization: Bearer, X-API-Token, X-Lab-Token, or lab_auth cookie. */
export function extractApiToken(req: Request): string | null {
  const h = req.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (m) return m[1].trim();
  const xApi = req.headers.get("x-api-token")?.trim();
  if (xApi) return xApi;
  const xLab = req.headers.get("x-lab-token")?.trim();
  if (xLab) return xLab;
  return cookieToken(req);
}

export function cookieToken(req: Request): string | null {
  const raw = req.headers.get("cookie") || "";
  const m = new RegExp(`(?:^|;\\s*)${LAB_AUTH_COOKIE}=([^;]*)`).exec(raw);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1].trim());
  } catch {
    return m[1].trim() || null;
  }
}

export function tokenMatches(got: string | null, expected: string | undefined): boolean {
  return Boolean(got && expected && timingSafeEqual(got, expected));
}

export function isAuthenticated(req: Request, env: Env): boolean {
  return tokenMatches(extractApiToken(req), env.LAB_INGEST_TOKEN);
}

export function authCookieHeader(token: string, req: Request, maxAgeSec = 60 * 60 * 24 * 30): string {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${LAB_AUTH_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

export function clearAuthCookieHeader(req: Request): string {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${LAB_AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
