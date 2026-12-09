import { renderSummaryMarkdown } from "./summary.js";
import type { Campaign, Env } from "./types.js";

export async function patchCheckRun(
  env: Env,
  campaign: Campaign,
  conclusion: "success" | "failure",
): Promise<{ ok: boolean; message: string; status?: number; body?: unknown }> {
  if (!env.GITHUB_TOKEN) {
    return {
      ok: false,
      message:
        "GITHUB_TOKEN not set on the lab service. Set the GITHUB_TOKEN env var (compose/.env), or dispatch conclude-gate.yml with a repo token.",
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
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
      "user-agent": "chronos-hw-test-dashboard-demo",
    },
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
