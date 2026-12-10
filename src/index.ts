import { loadHardwareValidation } from "./catalog.ts";
import { renderDashboardHtml, renderResultPage } from "./dashboard.ts";
import { dispatchConcludeWorkflow, patchCheckRun } from "./github.ts";
import {
  getByBuildKey,
  getCampaign,
  ingestCampaign,
  listCampaigns,
  markReady,
  updateManual,
} from "./store.ts";
import { renderReportJson, renderSummaryMarkdown } from "./summary.ts";
import type { Env, IngestPayload, TestStatus } from "./types.ts";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
}

function text(body: string, status = 200, type = "text/plain; charset=utf-8"): Response {
  return new Response(body, {
    status,
    headers: { "content-type": type, "access-control-allow-origin": "*" },
  });
}

/** Accept Authorization: Bearer, X-API-Token, or X-Lab-Token. */
function apiToken(req: Request): string | null {
  const h = req.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (m) return m[1].trim();
  const xApi = req.headers.get("x-api-token")?.trim();
  if (xApi) return xApi;
  const xLab = req.headers.get("x-lab-token")?.trim();
  return xLab || null;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function tokenMatches(got: string | null, expected: string | undefined): boolean {
  return Boolean(got && expected && timingSafeEqual(got, expected));
}

function unauthorized(error: string, message: string): Response {
  return json({ error, message }, 401);
}

/** Any configured lab API token (ingest or QA) — used for all /api/* reads. */
function requireAnyApiToken(req: Request, env: Env): Response | null {
  const got = apiToken(req);
  if (tokenMatches(got, env.LAB_INGEST_TOKEN) || tokenMatches(got, env.LAB_QA_TOKEN)) {
    return null;
  }
  return unauthorized(
    "API token required",
    "Send Authorization: Bearer <LAB_INGEST_TOKEN|LAB_QA_TOKEN>, X-API-Token, or X-Lab-Token (local demo: demo-ingest-token / demo-qa-token).",
  );
}

function requireToken(req: Request, expected: string | undefined, label: string): Response | null {
  if (!expected) {
    return unauthorized(
      `${label} required`,
      `Send Authorization: Bearer <${label}>, X-API-Token, or X-Lab-Token (local demo: demo-qa-token / demo-ingest-token).`,
    );
  }
  const got = apiToken(req);
  if (!tokenMatches(got, expected)) {
    return unauthorized(
      `${label} required`,
      `Send Authorization: Bearer <${label}>, X-API-Token, or X-Lab-Token (local demo: demo-qa-token / demo-ingest-token).`,
    );
  }
  return null;
}

function decodeBuildKey(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** HTTP API + dashboard handler (Fetch Request/Response). */
export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
        "access-control-allow-headers": "authorization,content-type,x-api-token,x-lab-token",
      },
    });
  }

  if (pathname === "/" && request.method === "GET") {
    const demoQaPrefill = env.LAB_QA_TOKEN === "demo-qa-token" ? "demo-qa-token" : undefined;
    return text(renderDashboardHtml(listCampaigns(), demoQaPrefill), 200, "text/html; charset=utf-8");
  }

  // All /api/* require a lab API token once SSO is off on the public URL.
  // Role-specific routes below still require LAB_INGEST_TOKEN or LAB_QA_TOKEN.
  if (pathname.startsWith("/api/")) {
    const denied = requireAnyApiToken(request, env);
    if (denied) return denied;
  }

  if ((pathname === "/api/catalog" || pathname === "/api/hardware-validation") && request.method === "GET") {
    const hv = loadHardwareValidation();
    return json({
      layout: {
        spectre: ".github/hardware-validation/{bench.yaml,runner.json}",
        mockRunner: "mock_validation/ + scripts/mock_supervise.mjs",
        manualQa: "lab/manual-qa.json (demo app only)",
      },
      bench: hv.bench,
      runner: hv.runner,
      defaults: hv.defaults,
      policy: hv.policy,
      manualQa: hv.manualQa,
    });
  }

  if (pathname === "/api/campaigns" && request.method === "GET") {
    return json({ campaigns: listCampaigns() });
  }

  if (pathname === "/api/campaigns" && request.method === "POST") {
    const denied = requireToken(request, env.LAB_INGEST_TOKEN, "LAB_INGEST_TOKEN");
    if (denied) return denied;
    let payload: IngestPayload;
    try {
      payload = (await request.json()) as IngestPayload;
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    if (!payload.buildKey || !payload.candidateVersion || !payload.headSha) {
      return json({ error: "buildKey, candidateVersion, and headSha required" }, 400);
    }
    if (
      !Array.isArray(payload.autoTests) ||
      !Array.isArray(payload.manualTests) ||
      !Array.isArray(payload.firmware) ||
      !Array.isArray(payload.phases)
    ) {
      return json(
        {
          error: "incomplete ingest payload",
          message:
            "autoTests, manualTests, firmware, and phases arrays are required. Lab does not invent campaign data — POST the payload from mock_supervise / CI.",
        },
        400,
      );
    }
    const campaign = ingestCampaign(env, payload);
    return json({ ok: true, campaign, summary_md: renderSummaryMarkdown(campaign) }, 201);
  }

  const campaignMatch =
    /^\/api\/campaigns\/([^/]+)(?:\/(manual|conclude|ready|annotation|report\.json|summary\.md)(?:\/([^/]+))?)?$/.exec(
      pathname,
    );
  if (campaignMatch) {
    const id = decodeBuildKey(campaignMatch[1]);
    const action = campaignMatch[2];
    const testId = campaignMatch[3] ? decodeBuildKey(campaignMatch[3]) : undefined;
    const campaign = getCampaign(id) || getByBuildKey(id);
    if (!campaign) return json({ error: "campaign not found" }, 404);

    if (!action && request.method === "GET") {
      return json({ campaign });
    }

    if (action === "summary.md" && request.method === "GET") {
      return text(renderSummaryMarkdown(campaign), 200, "text/markdown; charset=utf-8");
    }

    if (action === "report.json" && request.method === "GET") {
      return json(renderReportJson(campaign));
    }

    if (action === "annotation" && request.method === "GET") {
      return json(campaign.annotation);
    }

    if (action === "manual" && request.method === "PATCH" && testId) {
      const denied = requireToken(request, env.LAB_QA_TOKEN, "LAB_QA_TOKEN");
      if (denied) return denied;
      let body: { status?: TestStatus; details?: string; updatedBy?: string };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return json({ error: "invalid JSON" }, 400);
      }
      if (!body.status) return json({ error: "status required" }, 400);
      const updated = updateManual(campaign.id, testId, body.status, body.updatedBy ?? "qa", body.details);
      if (!updated) return json({ error: "manual test not found" }, 404);
      return json({ ok: true, campaign: updated });
    }

    if ((action === "ready" || action === "conclude") && request.method === "POST") {
      const denied = requireToken(request, env.LAB_QA_TOKEN, "LAB_QA_TOKEN");
      if (denied) return denied;
      if (campaign.gate !== "passed") {
        return json(
          {
            error: "manuals_pending_or_failed",
            message: "All required manual tests must be PASS before Ready / conclude.",
            campaign,
          },
          409,
        );
      }

      // Primary durable path: workflow_dispatch conclude-gate.yml (fetches statuses from this service).
      const dispatched = await dispatchConcludeWorkflow(env, campaign);
      const saved = markReady(campaign.id, {
        ok: dispatched.ok,
        at: new Date().toISOString(),
        message: dispatched.message,
        workflow: dispatched.workflow,
        status: dispatched.status,
        body: dispatched.body,
      });

      // Optional direct Checks API patch when token can write checks (handy for local demos).
      let checkPatch: Awaited<ReturnType<typeof patchCheckRun>> | undefined;
      if (action === "conclude" || url.searchParams.get("also_patch") === "1") {
        checkPatch = await patchCheckRun(env, saved ?? campaign, "success");
      }

      const ok = dispatched.ok || Boolean(checkPatch?.ok);
      return json(
        {
          ok,
          ready: true,
          dispatch: dispatched,
          checkPatch,
          proof: dispatched.proof,
          campaign: saved ?? campaign,
          message: dispatched.ok
            ? dispatched.message
            : checkPatch?.ok
              ? checkPatch.message
              : dispatched.message,
        },
        ok ? 200 : 502,
      );
    }
  }

  const resultsMatch = /^\/results\/(.+)$/.exec(pathname);
  if (resultsMatch && request.method === "GET") {
    const buildKey = decodeBuildKey(resultsMatch[1]);
    const campaign = getByBuildKey(buildKey) || getCampaign(buildKey);
    if (!campaign) {
      return text(`No campaign for buildKey ${buildKey}. Ingest from CI / mock_supervise first.`, 404);
    }
    if (url.searchParams.get("format") === "json") {
      return json({
        buildKey: campaign.buildKey,
        resultUrl: campaign.resultUrl,
        overall: campaign.overall,
        gate: campaign.gate,
        annotation: campaign.annotation,
        report: renderReportJson(campaign),
      });
    }
    return text(renderResultPage(campaign), 200, "text/html; charset=utf-8");
  }

  if (pathname === "/health") {
    return json({
      ok: true,
      demo: true,
      persistence: "sqlite",
      campaigns: listCampaigns().length,
    });
  }

  return json({ error: "not found", path: pathname }, 404);
}
