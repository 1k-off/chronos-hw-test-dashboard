import type { Env } from "./types.ts";

/** Load lab env from process.env (Node / Docker). */
export function loadEnv(env: NodeJS.ProcessEnv = process.env): Env {
  const publicBase =
    env.PUBLIC_BASE_URL?.trim() ||
    env.LAB_PUBLIC_BASE_URL?.trim() ||
    `http://127.0.0.1:${env.PORT || "8787"}`;

  return {
    PUBLIC_BASE_URL: publicBase.replace(/\/$/, ""),
    GITHUB_OWNER: env.GITHUB_OWNER?.trim() || "1k-off",
    GITHUB_REPO: env.GITHUB_REPO?.trim() || "chronos-hw-test-dashboard",
    CHECK_NAME: env.CHECK_NAME?.trim() || "hardware-validation-gate",
    CONCLUDE_WORKFLOW: env.CONCLUDE_WORKFLOW?.trim() || "conclude-gate.yml",
    READY_SECRET: emptyToUndef(env.READY_SECRET),
    // Local / compose demo defaults (match .env.example). Override or clear for production.
    LAB_INGEST_TOKEN: emptyToUndef(env.LAB_INGEST_TOKEN) ?? "demo-ingest-token",
    GITHUB_TOKEN: emptyToUndef(env.GITHUB_TOKEN),
    GITHUB_APP_ID: emptyToUndef(env.GITHUB_APP_ID),
    GITHUB_APP_PRIVATE_KEY: emptyToUndef(env.GITHUB_APP_PRIVATE_KEY),
    GITHUB_APP_INSTALLATION_ID: emptyToUndef(env.GITHUB_APP_INSTALLATION_ID),
    GITHUB_APP_SLUG: emptyToUndef(env.GITHUB_APP_SLUG),
    LAB_DB_PATH: emptyToUndef(env.LAB_DB_PATH),
  };
}

function emptyToUndef(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}
