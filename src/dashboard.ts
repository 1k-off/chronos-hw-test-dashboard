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

const fontLinks = `
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
`;

const sharedCss = `
    :root {
      --bg: #111318;
      --panel: #181b21;
      --elevated: #1e2229;
      --border: #2a2f38;
      --text: #e8eaed;
      --muted: #9aa3af;
      --ok: #3dd68c;
      --bad: #f07178;
      --pending: #e6b450;
      --accent: #6cb6ff;
      --font: "IBM Plex Sans", "Segoe UI", sans-serif;
      --mono: "IBM Plex Mono", ui-monospace, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: var(--font);
      font-size: 15px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    code { font-family: var(--mono); font-size: .86em; }
`;

const shellCss = `
    header.top {
      padding: 1.35rem 1.75rem;
      border-bottom: 1px solid var(--border);
      background: var(--bg);
      display: flex; flex-wrap: wrap; gap: .75rem 1.5rem; align-items: flex-start;
      justify-content: space-between;
    }
    header.top .titles { max-width: 44rem; }
    header.top h1 {
      margin: 0 0 .25rem; font-size: 1.35rem; font-weight: 600; letter-spacing: -0.01em;
    }
    header.top p { margin: 0; color: var(--muted); font-size: .92rem; }
    header.top .actions-top { display: flex; gap: .75rem; align-items: center; flex-wrap: wrap; }
    header.top form { margin: 0; }
    header.top button.logout {
      background: transparent; color: var(--muted); border: 1px solid var(--border);
      border-radius: 6px; padding: .35rem .75rem; cursor: pointer; font: inherit; font-size: .88rem;
    }
    header.top button.logout:hover { color: var(--text); border-color: #3d4450; }
    main { padding: 1.5rem 1.75rem 3rem; max-width: 1100px; }
    .ok { color: var(--ok); font-weight: 600; }
    .bad { color: var(--bad); font-weight: 600; }
    .pending { color: var(--pending); font-weight: 600; }
    .badge {
      display: inline-block; font-size: .72rem; font-weight: 600; letter-spacing: .03em;
      padding: .3rem .55rem; border-radius: 4px; background: var(--elevated); color: var(--muted);
      text-transform: uppercase;
    }
    .badge.ok { color: var(--ok); background: #143524; }
    .badge.bad { color: var(--bad); background: #3a1d22; }
    .badge.pending { color: var(--pending); background: #3a2e14; }
    .meta, .hint, .empty { color: var(--muted); font-size: .9rem; }
    .ref-pill {
      display: inline-block; font-family: var(--mono); font-size: .78rem; font-weight: 500;
      padding: .2rem .45rem; border-radius: 4px; background: var(--elevated); color: var(--muted);
    }
    .ref-pill.main { color: var(--ok); }
    .ref-pill.dev { color: var(--accent); }
    .ref-pill.feature { color: var(--pending); }
    .ref-pill.unknown { color: var(--muted); }
    table.data {
      width: 100%; border-collapse: collapse; font-size: .9rem;
      background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
      overflow: hidden;
    }
    table.data th, table.data td {
      border: none; border-bottom: 1px solid var(--border);
      padding: .85rem 1rem; text-align: left; vertical-align: middle;
    }
    table.data th {
      background: var(--elevated); color: var(--muted); font-weight: 500;
      font-size: .72rem; text-transform: uppercase; letter-spacing: .04em;
    }
    table.data tbody tr:last-child td { border-bottom: none; }
    table.data tbody tr:hover td { background: transparent; }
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
  <table class="data versions">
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
  ${fontLinks}
  <style>
    ${sharedCss}
    main.login {
      min-height: 100vh; display: grid; place-items: center; padding: 1.5rem;
    }
    .card {
      width: min(24rem, 100%); background: var(--panel); border: 1px solid var(--border);
      border-radius: 8px; padding: 1.5rem 1.35rem;
    }
    h1 { margin: 0 0 .35rem; font-size: 1.35rem; font-weight: 600; }
    .sub { margin: 0 0 1.1rem; color: var(--muted); font-size: .92rem; }
    label { display: block; font-size: .85rem; color: var(--muted); margin-bottom: .35rem; }
    input[type="password"] {
      width: 100%; background: var(--bg); border: 1px solid var(--border); color: var(--text);
      border-radius: 6px; padding: .55rem .7rem; font-family: var(--mono); font-size: .95rem;
    }
    button {
      margin-top: .9rem; width: 100%; background: #238636; border: 1px solid #238636;
      color: #fff; border-radius: 6px; padding: .55rem .75rem; font: inherit; cursor: pointer;
    }
    button:hover { background: #2ea043; }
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
  ${fontLinks}
  <style>
    ${sharedCss}
    main { max-width: 36rem; margin: 0 auto; padding: 2rem 1.25rem; }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 1.35rem;
    }
    h1 { margin: 0 0 .35rem; font-size: 1.35rem; font-weight: 600; }
    .sub { margin: 0 0 1rem; color: var(--muted); font-size: .92rem; }
    .ok { color: var(--ok); }
    button {
      background: #238636; border: 1px solid #238636; color: #fff; border-radius: 6px;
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
  ${fontLinks}
  <style>
    ${sharedCss}
    ${shellCss}
    h2 {
      margin: 0 0 .35rem; font-size: 1.05rem; font-weight: 600; color: var(--text);
    }
    .page-intro { margin: 0 0 1.25rem; color: var(--muted); font-size: .92rem; max-width: 40rem; }
  </style>
</head>
<body>
  ${topHeader({ githubAppConfigured: opts?.githubAppConfigured })}
  <main>
    <h2>Versions</h2>
    <p class="page-intro">
      Each row is one Hardware Validation run. Open a version for results and manual QA.
      Ready re-runs that same pipeline.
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
  ${fontLinks}
  <style>
    ${sharedCss}
    ${shellCss}
    main { max-width: 960px; }
    .campaign { padding: 0; }
    .campaign > header { margin-bottom: 1.5rem; }
    .campaign h2 {
      margin: 0 0 .4rem; font-size: 1.2rem; font-weight: 600; font-family: var(--mono);
    }
    .campaign h3 {
      margin: 1.75rem 0 .65rem; font-size: .8rem; font-weight: 500;
      color: var(--muted); text-transform: uppercase; letter-spacing: .04em;
    }
    .status-hero {
      margin: .85rem 0 1rem; padding: .9rem 1rem; border-radius: 8px;
      background: var(--panel); border: 1px solid var(--border);
      display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; align-items: center;
    }
    .status-hero .detail { color: var(--muted); font-size: .9rem; }
    .req {
      font-size: .7rem; color: var(--pending); background: #3a2e14;
      padding: .05rem .35rem; border-radius: 3px; margin-left: .25rem;
    }
    button {
      background: var(--elevated); color: var(--text); border: 1px solid var(--border);
      border-radius: 5px; padding: .3rem .55rem; cursor: pointer; font: inherit; font-size: .82rem;
    }
    button:hover { border-color: #3d4450; }
    button:disabled { opacity: .4; cursor: not-allowed; }
    button.ready-btn {
      background: #238636; border-color: #238636; color: #fff;
      margin-top: .75rem; padding: .45rem .9rem; font-size: .9rem;
    }
    button.ready-btn:hover:not(:disabled) { background: #2ea043; }
    .actions { white-space: nowrap; }
    .ready-status { margin-left: .65rem; color: var(--muted); font-size: .88rem; }
    pre.summary {
      background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
      padding: .85rem; overflow: auto; max-height: 22rem;
      font-family: var(--mono); font-size: .78rem;
    }
    details { margin-top: 1.5rem; color: var(--muted); }
    details summary { cursor: pointer; }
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
      <table class="data">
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
      <table class="data">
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
      <table class="data">
        <thead><tr><th>Test</th><th>Result</th><th>Details</th></tr></thead>
        <tbody>${autos}${more}</tbody>
      </table>
    </section>

    <section>
      <h3>Manual QA</h3>
      <p class="hint">Required manuals must be PASS. Then Ready re-runs this same Hardware Validation run so the pipeline can go green.</p>
      <table class="data">
        <thead><tr><th>Test</th><th>Result</th><th>Details</th><th>Update</th></tr></thead>
        <tbody>${manuals}</tbody>
      </table>
      <p>
        <button type="button" class="ready-btn" data-ready="${esc(c.id)}" ${c.gate === "passed" ? "" : "disabled"}>
          ${readyLabel}
        </button>
        <span class="ready-status" id="ready-${esc(c.id)}">${c.readyAt ? esc(`Ready at ${c.readyAt}`) : ""}</span>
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
  ${fontLinks}
  <style>
    ${sharedCss}
    ${shellCss}
    main { max-width: 52rem; margin: 0 auto; padding: 2rem 1.25rem; }
    h1 { font-size: 1.35rem; font-weight: 600; }
    pre {
      background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
      padding: 1rem; overflow: auto; font-size: .82rem; font-family: var(--mono);
    }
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
