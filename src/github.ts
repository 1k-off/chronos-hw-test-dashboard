import { createHmac, timingSafeEqual } from "node:crypto";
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

export async function patchCheckRun(
  env: Env,
  campaign: Campaign,
  conclusion: "success" | "failure",
): Promise<{ ok: boolean; message: string; status?: number; body?: unknown }> {
  if (!env.GITHUB_TOKEN) {
    return {
      ok: false,
      message:
        "GITHUB_TOKEN not set on the lab service. Set GITHUB_TOKEN (compose/.env), or use Ready → workflow_dispatch conclude-gate.yml.",
    };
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
    headers: ghHeaders(env.GITHUB_TOKEN),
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
 * Dispatch conclude-gate.yml so Actions can re-verify lab statuses and PATCH the check-run.
 * Durable path: statuses live in lab SQLite; workflow fetches them (no git push of results).
 */
export async function dispatchConcludeWorkflow(
  env: Env,
  campaign: Campaign,
): Promise<{ ok: boolean; message: string; status?: number; body?: unknown; workflow: string; proof: string }> {
  const workflow = env.CONCLUDE_WORKFLOW || "conclude-gate.yml";
  const proof = makeReadyProof(env, campaign);

  if (!env.GITHUB_TOKEN) {
    return {
      ok: false,
      workflow,
      proof,
      message:
        "GITHUB_TOKEN not set — cannot workflow_dispatch. Statuses are persisted in SQLite; set GITHUB_TOKEN (actions:write + checks:write) and click Ready again, or run conclude-gate.yml manually.",
    };
  }

  const owner = env.GITHUB_OWNER;
  const repo = env.GITHUB_REPO;
  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`;
  const payload = {
    ref: "main",
    inputs: {
      lab_campaign_id: campaign.id,
      check_run_id: campaign.checkRunId || "",
      head_sha: campaign.headSha || "",
      build_key: campaign.buildKey,
      ready_proof: proof,
      force_success: "false",
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: ghHeaders(env.GITHUB_TOKEN),
    body: JSON.stringify(payload),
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

  // workflow_dispatch returns 204 No Content on success
  if (res.status === 204 || res.ok) {
    return {
      ok: true,
      status: res.status,
      workflow,
      proof,
      message: `Dispatched ${workflow} for campaign ${campaign.id}`,
      body,
    };
  }

  return {
    ok: false,
    status: res.status,
    workflow,
    proof,
    message: `GitHub workflow_dispatch ${res.status}`,
    body,
  };
}
