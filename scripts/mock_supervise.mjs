#!/usr/bin/env node
/**
 * Mock of `python -m chronos_validation supervise --config … --suite … --output …`
 * Reads SPECTRE-shaped bench.yaml; writes report.json schema 2 + summary.md like Report.write().
 * Manual QA is NOT part of SPECTRE supervise — optional --manual-qa for lab ingest only.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { buildMockCampaign } from "../mock_validation/plan.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

const { values } = parseArgs({
  options: {
    config: { type: "string", default: ".github/hardware-validation/bench.yaml" },
    suite: { type: "string", default: "remote" },
    "run-id": { type: "string", default: "local" },
    output: { type: "string", default: "build/validation-ci" },
    "firmware-manifest": { type: "string", default: "" },
    "build-key": { type: "string", default: "" },
    candidate: { type: "string", default: "" },
    release: { type: "string", default: "" },
    "head-sha": { type: "string", default: "demohead0001" },
    "check-run-id": { type: "string", default: "" },
    "workflow-run-url": { type: "string", default: "" },
    "github-run-id": { type: "string", default: "" },
    "git-ref": { type: "string", default: "" },
    "lab-base-url": { type: "string", default: "" },
    "lab-token": { type: "string", default: "" },
    "manual-qa": { type: "string", default: "lab/manual-qa.json" },
    "manuals-all-pass": { type: "boolean", default: false },
  },
  allowPositionals: true,
});

const allowedSuites = new Set(["remote", "premerge", "contracts", "comprehensive", "extended"]);
if (!allowedSuites.has(values.suite)) {
  console.error(`Unknown suite ${values.suite}; expected one of ${[...allowedSuites].join("|")}`);
  process.exit(2);
}

const configPath = path.resolve(values.config);
const outDir = path.resolve(values.output);
const bench = parseYaml(await readFile(configPath, "utf8"));
if (bench?.schema_version !== 1 || !Array.isArray(bench.devices) || !bench.server) {
  throw new Error(`${configPath}: expected schema_version: 1, server, devices only`);
}

const defaults = JSON.parse(
  await readFile(path.join(repoRoot, "mock_validation", "defaults.json"), "utf8"),
);
const policy = JSON.parse(
  await readFile(path.join(repoRoot, "mock_validation", "policy.json"), "utf8"),
);
const runner = JSON.parse(
  await readFile(path.join(repoRoot, ".github", "hardware-validation", "runner.json"), "utf8"),
);

let manualQa = { manual: [] };
const manualPath = path.resolve(values["manual-qa"]);
try {
  manualQa = JSON.parse(await readFile(manualPath, "utf8"));
} catch {
  console.warn(`No manual QA file at ${manualPath} (ok for pure SPECTRE-shaped supervise)`);
}

const labBase = (values["lab-base-url"] || "http://127.0.0.1:8787").replace(/\/$/, "");
const built = buildMockCampaign({
  suite: values.suite,
  devices: bench.devices,
  defaults: {
    ...defaults,
    buildKey: values["build-key"] || defaults.buildKey,
    candidateVersion: values.candidate || defaults.candidateVersion,
    releaseVersion: values.release || defaults.releaseVersion,
  },
  policy,
  runner,
  runId: values["run-id"],
  headSha: values["head-sha"],
  checkRunId: values["check-run-id"],
  workflowRunUrl: values["workflow-run-url"],
  githubRunId: values["github-run-id"],
  gitRef: values["git-ref"],
  labBase,
  manuals: manualQa.manual || [],
  manualsAllPass: values["manuals-all-pass"],
  firmwareManifest: values["firmware-manifest"] || "",
});

await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "summary.md"), built.summaryMd);
await writeFile(path.join(outDir, "report.json"), JSON.stringify(built.report, null, 2));
await writeFile(path.join(outDir, "annotation.json"), JSON.stringify(built.annotation, null, 2));
await writeFile(path.join(outDir, "ingest-payload.json"), JSON.stringify(built.ingestPayload, null, 2));
await writeFile(path.join(outDir, "junit.xml"), built.junitXml);

if (values["lab-base-url"]) {
  const headers = { "content-type": "application/json" };
  if (values["lab-token"]) headers.authorization = `Bearer ${values["lab-token"]}`;
  try {
    const res = await fetch(`${labBase}/api/campaigns`, {
      method: "POST",
      headers,
      body: JSON.stringify(built.ingestPayload),
    });
    const body = await res.text();
    await writeFile(path.join(outDir, "ingest-response.json"), body);
    if (!res.ok) {
      console.warn(`Lab ingest HTTP ${res.status}: ${body.slice(0, 500)}`);
    } else {
      console.log(`Ingested into lab at ${labBase}`);
      try {
        const parsed = JSON.parse(body);
        if (parsed.campaign?.id) {
          built.report.campaign_id = parsed.campaign.id;
          await writeFile(path.join(outDir, "report.json"), JSON.stringify(built.report, null, 2));
        }
      } catch {
        /* ignore */
      }
    }
  } catch (err) {
    console.warn(`Lab ingest skipped: ${err.message}`);
    console.warn(
      "GitHub-hosted runners cannot reach 127.0.0.1 on your PC. Set LAB_BASE_URL (e.g. https://ctd.sandbox.ukad.dev) + LAB_INGEST_TOKEN.",
    );
  }
} else {
  console.warn(
    "Lab ingest skipped: --lab-base-url empty (CI: set Actions variable LAB_BASE_URL=https://ctd.sandbox.ukad.dev and secret LAB_INGEST_TOKEN).",
  );
}

const pending = built.report.summary.counts.manual_pending ?? 0;
const autoFail = built.report.results.some(
  (r) => r.stage !== "manual_qa" && ["FAIL", "BLOCKED", "INFRA_ERROR"].includes(r.status),
);
console.log(`mock supervise suite=${values.suite} config=${configPath}`);
console.log(`Wrote ${outDir}/{summary.md,report.json,junit.xml}`);
console.log(`manual_pending=${pending} auto_fail=${autoFail} overall=${built.report.summary.overall}`);
// SPECTRE supervise exit ignores demo manuals; report/gate job fails while manuals pending.
process.exit(autoFail ? 1 : 0);
