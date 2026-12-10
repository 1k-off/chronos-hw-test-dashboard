import {
  authCookieHeader,
  clearAuthCookieHeader,
  extractApiToken,
  isAuthenticated,
  tokenMatches,
} from "./auth.ts";
import { loadHardwareValidation } from "./catalog.ts";
import {
  renderDashboardHtml,
  renderGitHubAppSetupHtml,
  renderLoginHtml,
  renderResultPage,
  renderVersionDetailHtml,
} from "./dashboard.ts";
import { patchCheckRun, rerunFailedWorkflowJobs } from "./github.ts";
import {
  buildAppManifest,
  consumeSetupState,
  convertAppManifestCode,
  githubAppInstallUrl,
  githubAppManifestFormAction,
  hasGitHubAppCredentials,
  loadGitHubAppCredentials,
  newSetupState,
  resolveInstallationId,
  saveGitHubAppCredentials,
} from "./github-app.ts";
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

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      ...(extraHeaders ?? {}),
    },
  });
}

function text(
  body: string,
  status = 200,
  type = "text/html; charset=utf-8",
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": type,
      "access-control-allow-origin": "*",
      ...(extraHeaders ?? {}),
    },
  });
}

function unauthorized(error: string, message: string): Response {
  return json({ error, message }, 401);
}

function requireToken(req: Request, expected: string | undefined, label: string): Response | null {
  if (!expected) {
    return unauthorized(
      `${label} required`,
      `Send Authorization: Bearer <${label}>, X-API-Token, X-Lab-Token, or sign in (cookie). Local demo: demo-ingest-token.`,
    );
  }
  const got = extractApiToken(req);
  if (!tokenMatches(got, expected)) {
    return unauthorized(
      `${label} required`,
      `Send Authorization: Bearer <${label}>, X-API-Token, X-Lab-Token, or sign in (cookie). Local demo: demo-ingest-token.`,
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

function redirect(location: string, extraHeaders?: Record<string, string>): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      ...(extraHeaders ?? {}),
    },
  });
}

function safeNext(raw: string | null | undefined): string {
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

async function readLoginToken(request: Request): Promise<{ token: string; next: string }> {
  const ctype = request.headers.get("content-type") || "";
  if (ctype.includes("application/json")) {
    const body = (await request.json()) as { token?: string; next?: string };
    return { token: String(body.token || "").trim(), next: safeNext(body.next) };
  }
  const textBody = await request.text();
  const params = new URLSearchParams(textBody);
  return { token: String(params.get("token") || "").trim(), next: safeNext(params.get("next")) };
}

function demoPrefill(env: Env): string | undefined {
  return env.LAB_INGEST_TOKEN === "demo-ingest-token" ? "demo-ingest-token" : undefined;
}

function requireUiAuth(request: Request, env: Env, nextPath: string): Response | null {
  if (isAuthenticated(request, env)) return null;
  return redirect(`/login?next=${encodeURIComponent(nextPath)}`);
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
        "access-control-allow-credentials": "true",
      },
    });
  }

  if (pathname === "/health") {
    return json({
      ok: true,
      demo: true,
      persistence: "sqlite",
      campaigns: listCampaigns().length,
    });
  }

  if (pathname === "/login" && request.method === "GET") {
    if (isAuthenticated(request, env)) {
      return redirect(safeNext(url.searchParams.get("next")));
    }
    return text(
      renderLoginHtml({
        next: safeNext(url.searchParams.get("next")),
        demoPrefill: demoPrefill(env),
      }),
    );
  }

  if (pathname === "/auth/login" && request.method === "POST") {
    let token = "";
    let next = "/";
    try {
      ({ token, next } = await readLoginToken(request));
    } catch {
      return text(renderLoginHtml({ error: "Invalid login body", demoPrefill: demoPrefill(env) }), 400);
    }
    if (!tokenMatches(token, env.LAB_INGEST_TOKEN)) {
      return text(
        renderLoginHtml({
          error: "Invalid token",
          next,
          demoPrefill: demoPrefill(env),
        }),
        401,
      );
    }
    return redirect(next, { "set-cookie": authCookieHeader(token, request) });
  }

  if (pathname === "/auth/logout" && request.method === "POST") {
    return redirect("/login", { "set-cookie": clearAuthCookieHeader(request) });
  }

  if (pathname === "/" && request.method === "GET") {
    const denied = requireUiAuth(request, env, "/");
    if (denied) return denied;
    return text(
      renderDashboardHtml(listCampaigns(), {
        githubAppConfigured: hasGitHubAppCredentials(env),
      }),
    );
  }

  const versionMatch = /^\/versions\/([^/]+)\/?$/.exec(pathname);
  if (versionMatch && request.method === "GET") {
    const denied = requireUiAuth(request, env, pathname);
    if (denied) return denied;
    const id = decodeBuildKey(versionMatch[1]);
    const campaign = getCampaign(id) || getByBuildKey(id);
    if (!campaign) {
      return text(`No version ${id}. Ingest from CI / mock_supervise first.`, 404, "text/plain; charset=utf-8");
    }
    return text(
      renderVersionDetailHtml(campaign, {
        githubAppConfigured: hasGitHubAppCredentials(env),
      }),
    );
  }

  if (pathname === "/setup/github-app" && request.method === "GET") {
    const denied = requireUiAuth(request, env, pathname);
    if (denied) return denied;
    const state = newSetupState();
    const publicBase = `${url.protocol}//${url.host}`;
    const manifest = buildAppManifest(env, publicBase);
    return text(
      renderGitHubAppSetupHtml({
        formAction: githubAppManifestFormAction(state),
        manifestJson: JSON.stringify(manifest),
        alreadyConfigured: hasGitHubAppCredentials(env),
      }),
    );
  }

  if (pathname === "/setup/github-app/callback" && request.method === "GET") {
    const denied = requireUiAuth(request, env, pathname + url.search);
    if (denied) return denied;
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const publicBase = `${url.protocol}//${url.host}`;
    if (!code) {
      return text(
        renderGitHubAppSetupHtml({
          formAction: githubAppManifestFormAction(newSetupState()),
          manifestJson: JSON.stringify(buildAppManifest(env, publicBase)),
          message: "Missing code from GitHub App manifest callback.",
        }),
        400,
      );
    }
    if (!consumeSetupState(state)) {
      // State is single-use; still accept code (GitHub may open callback in another tab).
      console.warn("[lab] GitHub App setup state mismatch — continuing with code conversion");
    }
    try {
      const creds = await convertAppManifestCode(code);
      saveGitHubAppCredentials({
        ...creds,
        owner: env.GITHUB_OWNER,
        repo: env.GITHUB_REPO,
      });
      return redirect(githubAppInstallUrl(creds.slug));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return text(
        renderGitHubAppSetupHtml({
          formAction: githubAppManifestFormAction(newSetupState()),
          manifestJson: JSON.stringify(buildAppManifest(env, publicBase)),
          message,
        }),
        502,
      );
    }
  }

  if (pathname === "/setup/github-app/complete" && request.method === "GET") {
    const denied = requireUiAuth(request, env, pathname + url.search);
    if (denied) return denied;
    const creds = loadGitHubAppCredentials(env);
    if (!creds) {
      return redirect("/setup/github-app");
    }
    const installationId = await resolveInstallationId(creds, env.GITHUB_OWNER, env.GITHUB_REPO);
    if (installationId) {
      saveGitHubAppCredentials({ ...creds, installationId });
    }
    return redirect("/");
  }

  // Unused webhook stub (manifest requires a URL; deliveries disabled).
  if (pathname === "/github/webhook" && request.method === "POST") {
    return json({ ok: true, ignored: true });
  }

  // All /api/* accept Bearer / X-API-Token / cookie session.
  if (pathname.startsWith("/api/")) {
    const denied = requireToken(request, env.LAB_INGEST_TOKEN, "LAB_INGEST_TOKEN");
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

      // Re-run failed jobs on the SAME Hardware Validation run (not a new Conclude Gate).
      const dispatched = await rerunFailedWorkflowJobs(env, campaign);
      const saved = markReady(campaign.id, {
        ok: dispatched.ok,
        at: new Date().toISOString(),
        message: dispatched.message,
        workflow: dispatched.workflow,
        status: dispatched.status,
        body: dispatched.body,
      });

      // Optional direct check patch (legacy /conclude?also_patch=1). Prefer same-run report job.
      let checkPatch: Awaited<ReturnType<typeof patchCheckRun>> | undefined;
      if (url.searchParams.get("also_patch") === "1") {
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
    const denied = requireUiAuth(request, env, pathname + url.search);
    if (denied) return denied;
    const buildKey = decodeBuildKey(resultsMatch[1]);
    const campaign = getByBuildKey(buildKey) || getCampaign(buildKey);
    if (!campaign) {
      return text(`No campaign for buildKey ${buildKey}. Ingest from CI / mock_supervise first.`, 404, "text/plain; charset=utf-8");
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
    return text(renderResultPage(campaign));
  }

  return json({ error: "not found", path: pathname }, 404);
}
