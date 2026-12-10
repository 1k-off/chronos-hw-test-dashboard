#!/usr/bin/env node
/**
 * Download a Hardware Validation artifact from GitHub Actions and POST ingest
 * to a local (or reachable) lab.
 *
 * DISABLED by default — live path is CI → LAB_BASE_URL ingest only.
 * Kept for emergency use: set ALLOW_PULL_INGEST=1 to run.
 *
 * Requires: gh CLI authenticated to the repo.
 *
 * Usage (only when re-enabled):
 *   ALLOW_PULL_INGEST=1 node scripts/pull-and-ingest.mjs --run-id 48521788296
 *   ALLOW_PULL_INGEST=1 npm run pull:ingest -- --run-id 48521788296
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

if (process.env.ALLOW_PULL_INGEST?.trim() !== "1") {
  console.error(
    "pull-and-ingest is disabled. Campaigns must arrive via CI POST to LAB_BASE_URL.\n" +
      "To force-enable this script: ALLOW_PULL_INGEST=1 npm run pull:ingest -- --run-id <id>",
  );
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

const { values } = parseArgs({
  options: {
    "run-id": { type: "string" },
    "from-dir": { type: "string" },
    repo: { type: "string", default: "1k-off/chronos-hw-test-dashboard" },
    "lab-base-url": { type: "string", default: "http://127.0.0.1:8787" },
    "lab-token": { type: "string", default: "demo-ingest-token" },
    "keep-dir": { type: "boolean", default: false },
  },
  allowPositionals: false,
});

const labBase = values["lab-base-url"].replace(/\/$/, "");
const token = values["lab-token"];
let workDir = values["from-dir"] ? path.resolve(values["from-dir"]) : null;

if (!workDir && !values["run-id"]) {
  console.error("Pass --run-id <github_run_id> or --from-dir <path-with-ingest-payload.json>");
  process.exit(2);
}

if (!workDir) {
  const runId = values["run-id"];
  const artifact = `hardware-validation-${runId}`;
  workDir = path.join(repoRoot, "build", `from-run-${runId}`);
  await rm(workDir, { recursive: true, force: true });
  await mkdir(workDir, { recursive: true });
  console.log(`Downloading artifact ${artifact} from run ${runId}…`);
  const dl = spawnSync(
    "gh",
    ["run", "download", runId, "-R", values.repo, "-n", artifact, "-D", workDir],
    { encoding: "utf8" },
  );
  if (dl.status !== 0) {
    console.error(dl.stderr || dl.stdout || `gh run download failed (exit ${dl.status})`);
    process.exit(dl.status || 1);
  }
}

const payloadPath = path.join(workDir, "ingest-payload.json");
let payloadText;
try {
  payloadText = await readFile(payloadPath, "utf8");
} catch {
  console.error(`Missing ${payloadPath}`);
  process.exit(1);
}

JSON.parse(payloadText); // validate before POST

const res = await fetch(`${labBase}/api/campaigns`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${token}`,
  },
  body: payloadText,
});
const body = await res.text();
const outPath = path.join(workDir, "ingest-response.json");
await writeFile(outPath, body);

if (!res.ok) {
  console.error(`Ingest HTTP ${res.status}: ${body.slice(0, 800)}`);
  process.exit(1);
}

let campaignId = "";
try {
  campaignId = JSON.parse(body)?.campaign?.id || "";
} catch {
  /* ignore */
}

console.log(`Ingested into ${labBase} (HTTP ${res.status})${campaignId ? ` campaign=${campaignId}` : ""}`);
console.log(`Open ${labBase}/ — pending required manuals should appear (gate=manuals_pending).`);
console.log(`Response: ${outPath}`);

if (!values["keep-dir"] && values["run-id"] && !values["from-dir"]) {
  // keep by default for debugging; only delete if user wants ephemeral — leave dir
}
