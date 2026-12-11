import { createSign, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Env } from "./types.ts";

export interface GitHubAppCredentials {
  id: number;
  slug: string;
  clientId?: string;
  pem: string;
  installationId?: number;
  owner?: string;
  repo?: string;
  createdAt?: string;
}

type CachedToken = { token: string; expiresAtMs: number };

let memoryCache: CachedToken | undefined;
let setupState: string | undefined;

function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

export function githubAppStorePath(): string {
  if (process.env.GITHUB_APP_STORE_PATH?.trim()) {
    return path.resolve(process.env.GITHUB_APP_STORE_PATH.trim());
  }
  return path.join(repoRoot(), "data", "github-app.json");
}

function normalizePem(pem: string): string {
  return pem.includes("\\n") ? pem.replace(/\\n/g, "\n") : pem;
}

export function loadGitHubAppCredentials(env: Env): GitHubAppCredentials | undefined {
  const fromEnvId = env.GITHUB_APP_ID?.trim();
  const fromEnvPem = env.GITHUB_APP_PRIVATE_KEY?.trim();
  const fromEnvInstall = env.GITHUB_APP_INSTALLATION_ID?.trim();

  if (fromEnvId && fromEnvPem) {
    return {
      id: Number(fromEnvId),
      slug: env.GITHUB_APP_SLUG?.trim() || "chronos-hw-lab",
      pem: normalizePem(fromEnvPem),
      installationId: fromEnvInstall ? Number(fromEnvInstall) : undefined,
      owner: env.GITHUB_OWNER,
      repo: env.GITHUB_REPO,
    };
  }

  const store = githubAppStorePath();
  if (!existsSync(store)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(store, "utf8")) as GitHubAppCredentials;
    if (!raw?.id || !raw?.pem) return undefined;
    return {
      ...raw,
      pem: normalizePem(raw.pem),
      owner: raw.owner || env.GITHUB_OWNER,
      repo: raw.repo || env.GITHUB_REPO,
    };
  } catch {
    return undefined;
  }
}

export function saveGitHubAppCredentials(creds: GitHubAppCredentials): void {
  const store = githubAppStorePath();
  mkdirSync(path.dirname(store), { recursive: true });
  writeFileSync(store, JSON.stringify({ ...creds, createdAt: new Date().toISOString() }, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  memoryCache = undefined;
}

export function hasGitHubAppCredentials(env: Env): boolean {
  return Boolean(loadGitHubAppCredentials(env));
}

function b64urlJson(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
}

/** GitHub App JWT (RS256), valid ~10 minutes. */
export function createAppJwt(appId: number | string, privateKeyPem: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlJson({ alg: "RS256", typ: "JWT" });
  const payload = b64urlJson({
    iat: now - 60,
    exp: now + 9 * 60,
    iss: String(appId),
  });
  const data = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(data);
  signer.end();
  const sig = signer.sign(normalizePem(privateKeyPem), "base64url");
  return `${data}.${sig}`;
}

async function ghAppFetch(url: string, jwt: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set("accept", "application/vnd.github+json");
  headers.set("authorization", `Bearer ${jwt}`);
  headers.set("x-github-api-version", "2022-11-28");
  headers.set("user-agent", "chronos-hw-test-dashboard-demo");
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return fetch(url, { ...init, headers });
}

export async function resolveInstallationId(
  creds: GitHubAppCredentials,
  owner: string,
  repo: string,
): Promise<number | undefined> {
  if (creds.installationId) return creds.installationId;
  const jwt = createAppJwt(creds.id, creds.pem);
  const res = await ghAppFetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/installation`,
    jwt,
  );
  if (!res.ok) return undefined;
  const body = (await res.json()) as { id?: number };
  return typeof body.id === "number" ? body.id : undefined;
}

/** Installation access token for Actions/Checks API calls. Cached until near expiry. */
export async function getInstallationAccessToken(env: Env): Promise<string | undefined> {
  const creds = loadGitHubAppCredentials(env);
  if (!creds) return undefined;

  if (memoryCache && memoryCache.expiresAtMs > Date.now() + 60_000) {
    return memoryCache.token;
  }

  const owner = creds.owner || env.GITHUB_OWNER;
  const repo = creds.repo || env.GITHUB_REPO;
  const installationId = await resolveInstallationId(creds, owner, repo);
  if (!installationId) return undefined;

  if (creds.installationId !== installationId) {
    saveGitHubAppCredentials({ ...creds, installationId, owner, repo });
  }

  const jwt = createAppJwt(creds.id, creds.pem);
  const res = await ghAppFetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    jwt,
    { method: "POST", body: "{}" },
  );
  if (!res.ok) {
    const text = await res.text();
    console.error(`[lab] GitHub App installation token failed: ${res.status} ${text.slice(0, 300)}`);
    return undefined;
  }
  const body = (await res.json()) as { token?: string; expires_at?: string };
  if (!body.token) return undefined;
  memoryCache = {
    token: body.token,
    expiresAtMs: body.expires_at ? Date.parse(body.expires_at) : Date.now() + 50 * 60_000,
  };
  return body.token;
}

/** Prefer GitHub App installation token; fall back to classic GITHUB_TOKEN / PAT. */
export async function resolveGitHubToken(env: Env): Promise<string | undefined> {
  const appToken = await getInstallationAccessToken(env);
  if (appToken) return appToken;
  return env.GITHUB_TOKEN;
}

export function newSetupState(): string {
  setupState = randomBytes(16).toString("hex");
  return setupState;
}

export function consumeSetupState(state: string | null): boolean {
  if (!state || !setupState || state !== setupState) return false;
  setupState = undefined;
  return true;
}

export function buildAppManifest(env: Env, publicBase?: string): Record<string, unknown> {
  const base = (publicBase || env.PUBLIC_BASE_URL).replace(/\/$/, "");
  return {
    name: "Chronos HW Lab",
    description: "Re-runs failed Hardware Validation jobs and updates hardware-validation checks for the firmware lab.",
    url: base,
    hook_attributes: {
      url: `${base}/github/webhook`,
      active: false,
    },
    redirect_url: `${base}/setup/github-app/callback`,
    setup_url: `${base}/setup/github-app/complete`,
    callback_urls: [`${base}/setup/github-app/callback`],
    public: false,
    default_permissions: {
      actions: "write",
      checks: "write",
      contents: "read",
      metadata: "read",
    },
  };
}

export async function convertAppManifestCode(code: string): Promise<GitHubAppCredentials> {
  const res = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "chronos-hw-test-dashboard-demo",
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GitHub App manifest conversion failed (${res.status}): ${text.slice(0, 400)}`);
  }
  const body = JSON.parse(text) as {
    id: number;
    slug: string;
    client_id?: string;
    pem: string;
  };
  return {
    id: body.id,
    slug: body.slug,
    clientId: body.client_id,
    pem: body.pem,
  };
}

export function githubAppInstallUrl(slug: string): string {
  return `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;
}

export function githubAppManifestFormAction(state: string): string {
  return `https://github.com/settings/apps/new?state=${encodeURIComponent(state)}`;
}
