import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveGitHubToken } from "./github-app.ts";
import { renderSummaryMarkdown } from "./summary.ts";
import type { Campaign, Env } from "./types.ts";

function ghHeaders(token: string): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "x-github-api-version": "2022-11-28",
    "content-type": "application/json",
    "user-agent": "chronos-hw-test-dashboard-demo",
  };
}

/** HMAC proof that Ready was requested for this campaign while gate=passed. */
export function makeReadyProof(env: Env, campaign: Campaign): string {
  const secret = env.READY_SECRET || env.LAB_INGEST_TOKEN || "demo-ready-secret";
  const payload = `${campaign.id}:${campaign.buildKey}:${campaign.checkRunId ?? ""}:${campaign.updatedAt}`;
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function verifyReadyProof(env: Env, campaign: Campaign, proof: string): boolean {
  const expected = makeReadyProof(env, campaign);
  try {
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(proof, "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function requireGitHubApiToken(
  env: Env,
): Promise<{ token?: string; error?: string }> {
  const token = await resolveGitHubToken(env);
  if (token) return { token };
  return {
    error:
      "GitHub auth not configured. Connect a GitHub App at /setup/github-app (recommended), or set GITHUB_TOKEN (PAT with workflow + repo) and restart the lab.",
  };
}

export async function patchCheckRun(
  env: Env,
  campaign: Campaign,
  conclusion: "success" | "failure",
): Promise<{ ok: boolean; message: string; status?: number; body?: unknown }> {
  const auth = await requireGitHubApiToken(env);
  if (!auth.token) {
    return { ok: false, message: auth.error || "GitHub token missing" };
  }
  if (!campaign.checkRunId) {
    return {
      ok: false,
      message: "Campaign has no checkRunId — CI must ingest the Checks API id from the select job.",
    };
  }

  const owner = env.GITHUB_OWNER;
  const repo = env.GITHUB_REPO;
  const summaryMd = renderSummaryMarkdown(campaign);
  const limit = 65535;
  const text =
    summaryMd.length > limit
      ? summaryMd.slice(0, limit - 40) + "\n\n_Truncated; see lab resultUrl._\n"
      : summaryMd;

  const payload = {
    name: env.CHECK_NAME || "hardware-validation-gate",
    status: "completed",
    conclusion,
    output: {
      title: `Hardware validation ${conclusion === "success" ? "success" : "failure"}`,
      summary: campaign.resultUrl
        ? `[Lab result](${campaign.resultUrl})${campaign.workflowRunUrl ? ` · [Workflow](${campaign.workflowRunUrl})` : ""}`
        : "Lab campaign concluded.",
      text,
    },
  };

  const url = `https://api.github.com/repos/${owner}/${repo}/check-runs/${campaign.checkRunId}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: ghHeaders(auth.token),
    body: JSON.stringify(payload),
  });

  const bodyText = await res.text();
  let body: unknown = bodyText;
  try {
    body = JSON.parse(bodyText);
  } catch {
    /* keep text */
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      message: `GitHub Checks API ${res.status}`,
      body,
    };
  }
  return { ok: true, status: res.status, message: `Check ${campaign.checkRunId} → ${conclusion}`, body };
}

/**
 * Re-run failed jobs on the same Hardware Validation Actions run.
 * After QA marks manuals PASS, the report job re-checks the lab and can go green.
 */
export async function rerunFailedWorkflowJobs(
  env: Env,
  campaign: Campaign,
): Promise<{ ok: boolean; message: string; status?: number; body?: unknown; workflow: string; proof: string }> {
  const proof = makeReadyProof(env, campaign);
  const workflow = "Hardware Validation";
  const runId = campaign.githubRunId?.trim();

  if (!runId) {
    return {
      ok: false,
      workflow,
      proof,
      message:
        "Campaign has no githubRunId — cannot re-run the same pipeline. Re-ingest from a new Actions run that sends githubRunId.",
    };
  }

  const auth = await requireGitHubApiToken(env);
  if (!auth.token) {
    return {
      ok: false,
      workflow,
      proof,
      message: auth.error || "GitHub token missing",
    };
  }

  const owner = env.GITHUB_OWNER;
  const repo = env.GITHUB_REPO;
  const url = `https://api.github.com/repos/${owner}/${repo}/actions/runs/${encodeURIComponent(runId)}/rerun-failed-jobs`;
  const res = await fetch(url, {
    method: "POST",
    headers: ghHeaders(auth.token),
  });

  const bodyText = await res.text();
  let body: unknown = bodyText || null;
  if (bodyText) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      /* keep text */
    }
  }

  if (res.status === 201 || res.status === 204 || res.ok) {
    const runUrl =
      campaign.workflowRunUrl ||
      `https://github.com/${owner}/${repo}/actions/runs/${runId}`;
    return {
      ok: true,
      status: res.status,
      workflow,
      proof,
      message: `Re-ran failed jobs on Hardware Validation run ${runId} (${runUrl})`,
      body,
    };
  }

  return {
    ok: false,
    status: res.status,
    workflow,
    proof,
    message: `GitHub rerun-failed-jobs ${res.status}`,
    body,
  };
}

/** @deprecated Prefer rerunFailedWorkflowJobs — kept for manual/tools. */
export async function dispatchConcludeWorkflow(
  env: Env,
  campaign: Campaign,
): Promise<{ ok: boolean; message: string; status?: number; body?: unknown; workflow: string; proof: string }> {
  return rerunFailedWorkflowJobs(env, campaign);
}
