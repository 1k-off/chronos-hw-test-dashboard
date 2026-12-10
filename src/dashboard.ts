import { pipelineBadge } from "./pipeline-status.ts";
import { renderSummaryMarkdown } from "./summary.ts";
import type { Campaign } from "./types.ts";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function statusClass(s: string): string {
  if (s === "PASS") return "ok";
  if (s === "pending") return "pending";
  return "bad";
}

function badgeClass(code: string): string {
  if (code === "passed") return "badge ok";
  if (code === "failed") return "badge bad";
  if (code === "waiting_qa" || code === "rerunning" || code === "in_progress") return "badge pending";
  return "badge";
}

function refKind(ref?: string): string {
  if (!ref) return "unknown";
  const r = ref.replace(/^refs\/heads\//, "");
  if (r === "main" || r === "master") return "main";
  if (r === "dev" || r === "develop") return "dev";
  return "feature";
}

function displayRef(ref?: string): string {
  if (!ref) return "—";
  return ref.replace(/^refs\/heads\//, "");
}

const sharedCss = `
    :root {
      --bg: #0d1117;
      --panel: #161b22;
      --border: #30363d;
      --text: #e6edf3;
      --muted: #8b949e;
      --ok: #3fb950;
      --bad: #f85149;
      --pending: #d29922;
      --accent: #58a6ff;
      --font: "IBM Plex Sans", "Segoe UI", sans-serif;
      --mono: "IBM Plex Mono", ui-monospace, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; background: radial-gradient(1200px 600px at 10% -10%, #1a2332, var(--bg));
      color: var(--text); font-family: var(--font); line-height: 1.45;
    }
    a { color: var(--accent); }
    code { font-family: var(--mono); font-size: .84em; }
`;

const shellCss = `
    header.top {
      padding: 1.5rem 1.75rem 1rem; border-bottom: 1px solid var(--border);
      background: linear-gradient(180deg, #121820, transparent);
      display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; align-items: flex-start;
      justify-content: space-between;
    }
    header.top .titles { max-width: 52rem; }
    header.top h1 { margin: 0 0 .35rem; font-size: 1.6rem; letter-spacing: .02em; }
    header.top p { margin: 0; color: var(--muted); }
    header.top .actions-top { display: flex; gap: .75rem; align-items: center; flex-wrap: wrap; }
    header.top form { margin: 0; }
    header.top button.logout {
      background: #21262d; color: var(--text); border: 1px solid var(--border);
      border-radius: 6px; padding: .35rem .7rem; cursor: pointer; font: inherit;
    }
    main { padding: 1.25rem 1.75rem 3rem; }
    .ok { color: var(--ok); font-weight: 600; }
    .bad { color: var(--bad); font-weight: 600; }
    .pending { color: var(--pending); font-weight: 600; }
    .badge {
      display: inline-block; font-size: .78rem; font-weight: 700; letter-spacing: .04em;
      padding: .35rem .65rem; border-radius: 6px; border: 1px solid var(--border);
      background: #21262d; text-transform: uppercase;
    }
    .badge.ok { color: var(--ok); border-color: #238636; background: rgba(35,134,54,.15); }
    .badge.bad { color: var(--bad); border-color: #da3633; background: rgba(248,81,73,.12); }
    .badge.pending { color: var(--pending); border-color: #9e6a03; background: rgba(210,153,34,.12); }
    .meta, .hint, .empty { color: var(--muted); font-size: .9rem; }
    .ref-pill {
      display: inline-block; font-family: var(--mono); font-size: .78rem;
      padding: .15rem .45rem; border-radius: 4px; border: 1px solid var(--border);
      background: #0d1117;
    }
    .ref-pill.main { border-color: #238636; color: var(--ok); }
    .ref-pill.dev { border-color: #1f6feb; color: var(--accent); }
    .ref-pill.feature { border-color: #9e6a03; color: var(--pending); }
    .ref-pill.unknown { color: var(--muted); }
`;

function topHeader(opts?: { githubAppConfigured?: boolean; crumb?: string }): string {
  const ghLink = opts?.githubAppConfigured
    ? `<a class="meta" href="/setup/github-app">GitHub App connected</a>`
    : `<a class="meta" href="/setup/github-app">Connect GitHub App</a>`;
  const crumb = opts?.crumb
    ? `<p class="meta" style="margin-top:.35rem">${opts.crumb}</p>`
    : `<p>Mocked SPECTRE-style hardware validation · automatic CI results + manual QA gate.</p>`;
  return `
  <header class="top">
    <div class="titles">
      <h1>Chronos firmware lab</h1>
      ${crumb}
    </div>
    <div class="actions-top">
      ${ghLink}
      <form method="post" action="/auth/logout">
        <button class="logout" type="submit">Sign out</button>
      </form>
    </div>
  </header>`;
}

function versionListRows(campaigns: Campaign[]): string {
  if (campaigns.length === 0) {
    return `<p class="empty">No versions yet. Each Hardware Validation run appears here after CI ingests results.</p>`;
  }
  const rows = campaigns
    .map((c) => {
      const badge = pipelineBadge(c);
      const kind = refKind(c.gitRef);
      const ref = displayRef(c.gitRef);
      const manualsPending = c.manualTests.filter((t) => t.required && t.status !== "PASS").length;
      return `
      <tr>
        <td>
          <a href="/versions/${encodeURIComponent(c.id)}"><code>${esc(c.buildKey)}</code></a>
          <div class="meta">${esc(c.candidateVersion)}</div>
        </td>
        <td><span class="ref-pill ${esc(kind)}" title="${esc(c.gitRef || "")}">${esc(ref)}</span></td>
        <td><span class="${badgeClass(badge.code)}">${esc(badge.label)}</span></td>
        <td class="${statusClass(c.autoOverall)}">${esc(c.autoOverall)}</td>
        <td>${manualsPending}</td>
        <td class="meta">${esc(c.updatedAt.slice(0, 19).replace("T", " "))}Z</td>
        <td class="meta">
          ${c.githubRunId ? `<code>#${esc(c.githubRunId)}</code>` : "—"}
          ${c.workflowRunUrl ? ` · <a href="${esc(c.workflowRunUrl)}">workflow</a>` : ""}
        </td>
      </tr>`;
    })
    .join("");

  return `
  <table class="versions">
    <thead>
      <tr>
        <th>Version</th>
        <th>Branch</th>
        <th>Pipeline</th>
        <th>Auto</th>
        <th>Manuals open</th>
        <th>Updated</th>
        <th>Actions run</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
}

export function renderLoginHtml(opts?: { error?: string; next?: string; demoPrefill?: string }): string {
  const next = opts?.next && opts.next.startsWith("/") ? opts.next : "/";
  const err = opts?.error ? `<p class="error">${esc(opts.error)}</p>` : "";
  const prefill = opts?.demoPrefill ? esc(opts.demoPrefill) : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in · Chronos firmware lab</title>
  <style>
    ${sharedCss}
    main.login {
      min-height: 100vh; display: grid; place-items: center; padding: 1.5rem;
    }
    .card {
      width: min(24rem, 100%); background: var(--panel); border: 1px solid var(--border);
      border-radius: 12px; padding: 1.5rem 1.35rem;
    }
    h1 { margin: 0 0 .35rem; font-size: 1.35rem; }
    .sub { margin: 0 0 1.1rem; color: var(--muted); font-size: .92rem; }
    label { display: block; font-size: .85rem; color: var(--muted); margin-bottom: .35rem; }
    input[type="password"] {
      width: 100%; background: #0d1117; border: 1px solid var(--border); color: var(--text);
      border-radius: 8px; padding: .55rem .7rem; font-family: var(--mono); font-size: .95rem;
    }
    button {
      margin-top: .9rem; width: 100%; background: #238636; border: 1px solid #2ea043;
      color: #fff; border-radius: 8px; padding: .55rem .75rem; font: inherit; cursor: pointer;
    }
    button:hover { filter: brightness(1.05); }
    .error { color: var(--bad); font-size: .9rem; margin: 0 0 .75rem; }
    .hint { margin: .85rem 0 0; color: var(--muted); font-size: .8rem; }
  </style>
</head>
<body>
  <main class="login">
    <form class="card" method="post" action="/auth/login">
      <h1>Chronos firmware lab</h1>
      <p class="sub">Sign in with the lab API token (<code>LAB_INGEST_TOKEN</code>).</p>
      ${err}
      <input type="hidden" name="next" value="${esc(next)}" />
      <label for="token">API token</label>
      <input id="token" name="token" type="password" value="${prefill}" autocomplete="current-password" required autofocus />
      <button type="submit">Sign in</button>
      <p class="hint">Same token CI uses for <code>Authorization: Bearer</code> / <code>X-API-Token</code>.</p>
    </form>
  </main>
</body>
</html>`;
}

export function renderGitHubAppSetupHtml(opts: {
  formAction: string;
  manifestJson: string;
  alreadyConfigured?: boolean;
  message?: string;
}): string {
  const note = opts.message ? `<p class="sub">${esc(opts.message)}</p>` : "";
  const status = opts.alreadyConfigured
    ? `<p class="sub ok">GitHub App credentials are already stored. You can recreate or reinstall below.</p>`
    : `<p class="sub">Creates a private GitHub App with <code>actions:write</code> + <code>checks:write</code>, then installs it on the lab repo. No long-lived PAT in <code>.env</code>.</p>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Connect GitHub App · Chronos firmware lab</title>
  <style>
    ${sharedCss}
    main { max-width: 36rem; margin: 0 auto; padding: 2rem 1.25rem; }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 1.35rem;
    }
    h1 { margin: 0 0 .35rem; font-size: 1.35rem; }
    .sub { margin: 0 0 1rem; color: var(--muted); font-size: .92rem; }
    .ok { color: var(--ok); }
    button {
      background: #238636; border: 1px solid #2ea043; color: #fff; border-radius: 8px;
      padding: .55rem .9rem; font: inherit; cursor: pointer;
    }
  </style>
</head>
<body>
  <main>
    <div class="card">
      <h1>Connect GitHub App</h1>
      ${status}
      ${note}
      <form action="${esc(opts.formAction)}" method="post">
        <input type="hidden" name="manifest" value="${esc(opts.manifestJson)}" />
        <button type="submit">Register GitHub App on GitHub</button>
      </form>
      <p class="sub" style="margin-top:1rem"><a href="/">← Back to versions</a></p>
    </div>
  </main>
</body>
</html>`;
}

/** Home: list of versions (one row per Actions campaign / git ref). */
export function renderDashboardHtml(
  campaigns: Campaign[],
  opts?: { githubAppConfigured?: boolean },
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Chronos firmware lab</title>
  <style>
    ${sharedCss}
    ${shellCss}
    table.versions { width: 100%; border-collapse: collapse; font-size: .9rem; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    th, td { border-bottom: 1px solid var(--border); padding: .65rem .75rem; text-align: left; vertical-align: top; }
    th { background: #21262d; color: var(--muted); font-weight: 600; font-size: .78rem; text-transform: uppercase; letter-spacing: .05em; }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: rgba(88,166,255,.04); }
    h2 { margin: 0 0 .85rem; font-size: 1.05rem; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
  </style>
</head>
<body>
  ${topHeader({ githubAppConfigured: opts?.githubAppConfigured })}
  <main>
    <h2>Versions</h2>
    <p class="hint" style="margin-top:-.4rem;margin-bottom:1rem">
      Each row is one Hardware Validation run (feature branch, <code>dev</code>, or <code>main</code>).
      Open a version for automatic results and manual QA. Ready re-runs <em>that same</em> pipeline.
    </p>
    ${versionListRows(campaigns)}
  </main>
</body>
</html>`;
}

/** Version detail: tests, manuals, Ready (same-run re-gate). */
export function renderVersionDetailHtml(
  c: Campaign,
  opts?: { githubAppConfigured?: boolean },
): string {
  const badge = pipelineBadge(c);
  const kind = refKind(c.gitRef);
  const ref = displayRef(c.gitRef);

  const manuals = c.manualTests
    .map(
      (t) => `
      <tr data-campaign="${esc(c.id)}" data-test="${esc(t.id)}">
        <td><code>${esc(t.name)}</code>${t.required ? ' <span class="req">required</span>' : ""}</td>
        <td class="${statusClass(t.status)}">${esc(t.status)}</td>
        <td>${esc(t.details ?? "")}</td>
        <td class="actions">
          <button type="button" data-action="PASS">PASS</button>
          <button type="button" data-action="FAIL">FAIL</button>
          <button type="button" data-action="pending">pending</button>
        </td>
      </tr>`,
    )
    .join("");

  const autos = c.autoTests
    .slice(0, 12)
    .map(
      (t) =>
        `<tr><td><code>${esc(t.name)}</code></td><td class="${statusClass(t.result)}">${esc(t.result)}</td><td>${esc(t.details)}</td></tr>`,
    )
    .join("");
  const more =
    c.autoTests.length > 12
      ? `<tr><td colspan="3"><em>… ${c.autoTests.length - 12} more automatic rows (see summary)</em></td></tr>`
      : "";

  const readyLabel =
    c.gate === "passed"
      ? c.githubRunId
        ? `Ready — re-run failed jobs on run #${esc(c.githubRunId)}`
        : "Ready — re-run pipeline (missing githubRunId)"
      : "Ready — waiting for required manuals";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(c.buildKey)} · Chronos firmware lab</title>
  <style>
    ${sharedCss}
    ${shellCss}
    .campaign {
      background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
      padding: 1rem 1.25rem 1.25rem;
    }
    .campaign h2 { margin: 0 0 .35rem; font-size: 1.25rem; font-family: var(--mono); }
    .campaign h3 { margin: 1.1rem 0 .4rem; font-size: .95rem; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
    .status-hero {
      margin: .75rem 0 1rem; padding: .85rem 1rem; border-radius: 8px;
      border: 1px solid var(--border); background: #0d1117;
      display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; align-items: center;
    }
    .status-hero .detail { color: var(--muted); font-size: .9rem; }
    table { width: 100%; border-collapse: collapse; font-size: .88rem; }
    th, td { border: 1px solid var(--border); padding: .4rem .55rem; text-align: left; vertical-align: top; }
    th { background: #21262d; color: var(--muted); font-weight: 600; }
    .req { font-size: .7rem; color: var(--pending); border: 1px solid var(--pending); padding: 0 .3rem; border-radius: 3px; }
    button {
      background: #21262d; color: var(--text); border: 1px solid var(--border);
      border-radius: 6px; padding: .25rem .55rem; cursor: pointer; font: inherit;
    }
    button:hover { border-color: var(--accent); }
    button:disabled { opacity: .45; cursor: not-allowed; }
    button.conclude { background: #238636; border-color: #2ea043; margin-top: .5rem; }
    .actions { white-space: nowrap; }
    pre.summary {
      background: #0d1117; border: 1px solid var(--border); padding: .75rem;
      overflow: auto; max-height: 22rem; font-family: var(--mono); font-size: .78rem;
    }
  </style>
</head>
<body>
  ${topHeader({
    githubAppConfigured: opts?.githubAppConfigured,
    crumb: `<a href="/">← Versions</a>`,
  })}
  <main>
  <article class="campaign" id="c-${esc(c.id)}">
    <header>
      <h2>${esc(c.buildKey)}</h2>
      <p class="meta">
        Candidate <code>${esc(c.candidateVersion)}</code>
        · branch <span class="ref-pill ${esc(kind)}">${esc(ref)}</span>
        · campaign <code>${esc(c.id)}</code>
      </p>
      <div class="status-hero">
        <span class="${badgeClass(badge.code)}">${esc(badge.label)}</span>
        <span class="detail">
          overall <strong class="${statusClass(c.overall)}">${esc(c.overall)}</strong>
          · gate <code>${esc(c.gate)}</code>
          · auto <span class="${statusClass(c.autoOverall)}">${esc(c.autoOverall)}</span>
        </span>
      </div>
      <p class="meta">
        <a href="/results/${encodeURIComponent(c.buildKey)}">resultUrl</a>
        ${c.workflowRunUrl ? `· <a href="${esc(c.workflowRunUrl)}">workflow</a>` : ""}
        ${c.githubRunId ? `· run <code>${esc(c.githubRunId)}</code>` : ""}
      </p>
    </header>

    <section>
      <h3>Phases</h3>
      <table>
        <thead><tr><th>Phase</th><th>PASS</th><th>FAIL</th><th>BLOCKED</th><th>INFRA_ERROR</th><th>N/A</th></tr></thead>
        <tbody>
          ${c.phases
            .map(
              (p) =>
                `<tr><td>${esc(p.phase)}</td><td>${p.PASS}</td><td>${p.FAIL}</td><td>${p.BLOCKED}</td><td>${p.INFRA_ERROR}</td><td>${p.NOT_APPLICABLE}</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section>
      <h3>Firmware</h3>
      <table>
        <thead><tr><th>Device</th><th>Before</th><th>Release</th><th>Candidate</th></tr></thead>
        <tbody>
          ${c.firmware
            .map(
              (f) =>
                `<tr><td>${esc(f.device)}</td><td>${esc(f.before)}</td><td>${esc(f.release)}</td><td>${esc(f.candidate)}</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section>
      <h3>Automatic results (sample)</h3>
      <table>
        <thead><tr><th>Test</th><th>Result</th><th>Details</th></tr></thead>
        <tbody>${autos}${more}</tbody>
      </table>
    </section>

    <section>
      <h3>Manual QA</h3>
      <p class="hint">Required manuals must be PASS. Then Ready re-runs <strong>this same</strong> Hardware Validation run (failed jobs only) so the pipeline can go green.</p>
      <table>
        <thead><tr><th>Test</th><th>Result</th><th>Details</th><th>Update</th></tr></thead>
        <tbody>${manuals}</tbody>
      </table>
      <p>
        <button type="button" class="conclude" data-ready="${esc(c.id)}" ${c.gate === "passed" ? "" : "disabled"}>
          ${readyLabel}
        </button>
        <span class="conclude-status" id="ready-${esc(c.id)}">${c.readyAt ? esc(`Ready at ${c.readyAt}`) : ""}</span>
      </p>
      ${
        c.readyDispatch
          ? `<p class="hint">Last Ready: ${esc(c.readyDispatch.ok ? "ok" : "failed")} — ${esc(c.readyDispatch.message)}</p>`
          : ""
      }
    </section>

    <details>
      <summary>summary.md</summary>
      <pre class="summary">${esc(renderSummaryMarkdown(c))}</pre>
    </details>
  </article>
  </main>
  <script>
    async function api(path, opts = {}) {
      const headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
      const res = await fetch(path, Object.assign({}, opts, { headers, credentials: 'same-origin' }));
      if (res.status === 401) {
        location.href = '/login?next=' + encodeURIComponent(location.pathname);
        return;
      }
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
      if (!res.ok) {
        const err = new Error(data.message || data.error || res.statusText || 'request failed');
        err.data = data;
        err.status = res.status;
        throw err;
      }
      return data;
    }

    document.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tr = btn.closest('tr');
        const campaignId = tr.dataset.campaign;
        const testId = tr.dataset.test;
        try {
          await api('/api/campaigns/' + campaignId + '/manual/' + encodeURIComponent(testId), {
            method: 'PATCH',
            body: JSON.stringify({ status: btn.dataset.action }),
          });
          location.reload();
        } catch (e) { alert(e.message); }
      });
    });

    document.querySelectorAll('button[data-ready]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.ready;
        const status = document.getElementById('ready-' + id);
        status.textContent = '…';
        try {
          const data = await api('/api/campaigns/' + id + '/ready', { method: 'POST', body: '{}' });
          status.textContent = data.message || 'Ready';
          setTimeout(() => location.reload(), 700);
        } catch (e) {
          status.textContent = e.message;
          setTimeout(() => location.reload(), 1200);
        }
      });
    });
  </script>
</body>
</html>`;
}

export function renderResultPage(c: Campaign): string {
  const badge = pipelineBadge(c);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Validation · ${esc(c.buildKey)}</title>
  <style>
    ${sharedCss}
    ${shellCss}
    main { max-width: 52rem; margin: 0 auto; padding: 2rem 1.25rem; }
    pre { background: #161b22; border: 1px solid var(--border); padding: 1rem; overflow: auto; font-size: .82rem; }
  </style>
</head>
<body>
  <main>
    <p><a href="/">← Versions</a>${c.id ? ` · <a href="/versions/${encodeURIComponent(c.id)}">open version</a>` : ""}</p>
    <h1>Hardware validation</h1>
    <p><span class="${badgeClass(badge.code)}">${esc(badge.label)}</span></p>
    <p>Result: <strong class="${statusClass(c.overall)}">${esc(c.overall)}</strong> · <code>${esc(c.buildKey)}</code>
       · branch <span class="ref-pill ${esc(refKind(c.gitRef))}">${esc(displayRef(c.gitRef))}</span></p>
    <p>Stable <code>resultUrl</code> for Studio metadata: <code>${esc(c.resultUrl)}</code></p>
    <pre>${esc(renderSummaryMarkdown(c))}</pre>
    <p><a href="/api/campaigns/${esc(c.id)}/annotation">annotation JSON</a>
       · <a href="/api/campaigns/${esc(c.id)}/report.json">report.json</a>
       · <a href="/api/campaigns/${esc(c.id)}/summary.md">summary.md</a></p>
  </main>
</body>
</html>`;
}
