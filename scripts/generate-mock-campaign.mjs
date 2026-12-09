#!/usr/bin/env node
/**
 * Generates SPECTRE-like summary.md + report.json (+ optional lab ingest).
 * Used by CI and local `npm run mock:summary`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

const DEMO_DEVICES = [
  "158812474185272",
  "158812474185248",
  "158812474185176",
  "158812474185204",
  "158812474185188",
];

const { values } = parseArgs({
  options: {
    out: { type: "string", default: "build/validation-ci" },
    "build-key": { type: "string", default: "esp_node_s/1.5.0.demo" },
    candidate: { type: "string", default: "1.5.0.demo" },
    release: { type: "string", default: "1.4.20.8315deb" },
    "head-sha": { type: "string", default: "demohead0001" },
    "check-run-id": { type: "string", default: "" },
    "workflow-run-id": { type: "string", default: "local" },
    "workflow-run-url": { type: "string", default: "" },
    "lab-base-url": { type: "string", default: "" },
    "lab-token": { type: "string", default: "" },
    "manuals-all-pass": { type: "boolean", default: false },
  },
});

const buildKey = values["build-key"];
const candidate = values.candidate;
const release = values.release;
const outDir = path.resolve(values.out);

function autoTests() {
  const rows = [
    {
      name: "bench_standby/before",
      result: "PASS",
      details: `${DEMO_DEVICES.length} device(s) in standby`,
    },
  ];
  for (const id of DEMO_DEVICES) {
    rows.push(
      {
        name: `release/${id}`,
        result: "PASS",
        details: `cached dev tag ${release} for esp32s3_spectre_node`,
      },
      {
        name: `provisioning_preflight/${id}`,
        result: "PASS",
        details: "restoration release cached; unsigned hardware verified",
      },
      {
        name: `firmware_install/${id}`,
        result: "PASS",
        details: `candidate firmware version verified (${candidate})`,
      },
      {
        name: `standby_wake/${id}`,
        result: "PASS",
        details: "ranging enabled",
      },
      {
        name: `configuration/${id}`,
        result: "PASS",
        details: "valid roundtrip and invalid update rejection",
      },
      {
        name: `standby_idle/${id}`,
        result: "PASS",
        details: "radio idle",
      },
      {
        name: `firmware_restore/${id}`,
        result: "PASS",
        details: "restoration release firmware version verified",
      },
    );
  }
  return rows;
}

function manuals(allPass) {
  const status = allPass ? "PASS" : "pending";
  return [
    {
      id: "visual-led",
      name: "manual/visual_led_pattern",
      required: true,
      status,
      details: "Confirm RGB status pattern on bench node #1",
    },
    {
      id: "button-reset",
      name: "manual/button_reset_recovery",
      required: true,
      status,
      details: "Hold reset 5s; node rejoins MQTT within 30s",
    },
    {
      id: "rf-smoke",
      name: "manual/rf_smoke_optional",
      required: false,
      status: allPass ? "PASS" : "pending",
      details: "Optional RF sniff — not required for gate",
    },
  ];
}

const tests = autoTests();
const manualTests = manuals(values["manuals-all-pass"]);
const firmware = DEMO_DEVICES.map((device) => ({
  device,
  before: release,
  release,
  candidate,
}));

const provisionPass = DEMO_DEVICES.length * 4 + 1;
const restoreCfg = DEMO_DEVICES.length * 3 + 1;
const restoreFw = DEMO_DEVICES.length;
const testsPass = Math.max(0, tests.length - provisionPass - restoreCfg - restoreFw);
const manualPass = manualTests.filter((t) => t.status === "PASS").length;
const manualPending = manualTests.filter((t) => t.required && t.status === "pending").length;
const overall = values["manuals-all-pass"] ? "PASS" : "pending";
const gate = values["manuals-all-pass"] ? "passed" : "manuals_pending";

const labBase = (values["lab-base-url"] || "http://127.0.0.1:8787").replace(/\/$/, "");
const resultUrl = `${labBase}/results/${encodeURIComponent(buildKey)}`;

const phases = [
  { phase: "provisioning", PASS: provisionPass, FAIL: 0, BLOCKED: 0, INFRA_ERROR: 0, NOT_APPLICABLE: 0 },
  { phase: "tests", PASS: testsPass, FAIL: 0, BLOCKED: 0, INFRA_ERROR: 0, NOT_APPLICABLE: 0 },
  {
    phase: "configuration_restoration",
    PASS: restoreCfg,
    FAIL: 0,
    BLOCKED: 0,
    INFRA_ERROR: 0,
    NOT_APPLICABLE: 0,
  },
  {
    phase: "firmware_restoration",
    PASS: restoreFw,
    FAIL: 0,
    BLOCKED: 0,
    INFRA_ERROR: 0,
    NOT_APPLICABLE: 0,
  },
  {
    phase: "manual_qa",
    PASS: manualPass,
    FAIL: 0,
    BLOCKED: 0,
    INFRA_ERROR: 0,
    NOT_APPLICABLE: manualTests.filter((t) => !t.required && t.status === "pending").length,
  },
];

function summaryMd() {
  const lines = [
    "# Hardware validation",
    "",
    `Result: **${overall}**`,
    "",
    "Scope: hardware_campaign",
    "",
    `Devices: ${DEMO_DEVICES.length} available, 0 excluded.`,
    "Configuration restored: True. Firmware restored: True.",
    "",
    `Build key: \`${buildKey}\``,
    `Result page: ${resultUrl}`,
    `Gate: \`${gate}\` (auto=PASS)`,
    "",
    "| Phase | PASS | FAIL | BLOCKED | INFRA_ERROR | NOT_APPLICABLE |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const p of phases) {
    lines.push(
      `| ${p.phase} | ${p.PASS} | ${p.FAIL} | ${p.BLOCKED} | ${p.INFRA_ERROR} | ${p.NOT_APPLICABLE} |`,
    );
  }
  lines.push("", "## Excluded devices", "", "None.", "", "## Firmware", "");
  lines.push("| Device | Before | Release | Candidate |");
  lines.push("| --- | --- | --- | --- |");
  for (const row of firmware) {
    lines.push(`| ${row.device} | ${row.before} | ${row.release} | ${row.candidate} |`);
  }
  lines.push("", "## Results", "");
  lines.push("| Test | Result | Details |");
  lines.push("| --- | --- | --- |");
  for (const t of tests) {
    lines.push(`| ${t.name} | ${t.result} | ${t.details} |`);
  }
  lines.push("", "### Manual QA", "");
  lines.push("| Test | Required | Result | Details |");
  lines.push("| --- | --- | --- | --- |");
  for (const t of manualTests) {
    lines.push(`| ${t.name} | ${t.required ? "yes" : "no"} | ${t.status} | ${t.details} |`);
  }
  lines.push("");
  return lines.join("\n");
}

const campaignId = `ci-${values["workflow-run-id"]}`;
const report = {
  schema_version: 2,
  demo: true,
  campaign_id: campaignId,
  build_key: buildKey,
  summary: {
    overall,
    auto_overall: "PASS",
    gate,
    counts: {
      auto: tests.length,
      manual: manualTests.length,
      manual_pending: manualPending,
    },
    stages: phases,
  },
  firmware_under_test: {
    fw: candidate,
    hardwareProfile: "esp32s3_spectre_node",
    securityProfile: "unsigned",
  },
  firmware: firmware.map((f) => ({
    device: f.device,
    before: f.before,
    previous: f.release,
    candidate: f.candidate,
  })),
  results: [
    ...tests.map((t) => ({
      name: t.name,
      stage: "tests",
      status: t.result,
      detail: t.details,
      kind: "automatic",
    })),
    ...manualTests.map((t) => ({
      name: t.name,
      stage: "manual_qa",
      status: t.status,
      detail: t.details,
      kind: "manual",
      required: t.required,
    })),
  ],
  result_url: resultUrl,
};

const annotation = {
  buildKey,
  validationResultUrl: resultUrl,
  validationStatus: overall === "PASS" ? "PASS" : overall === "FAIL" ? "FAIL" : "pending",
  validationRunId: String(values["workflow-run-id"]),
  validatedAt: overall === "PASS" ? new Date().toISOString() : undefined,
  schemaVersion: "lab-demo-1",
};

const ingestPayload = {
  buildKey,
  candidateVersion: candidate,
  releaseVersion: release,
  headSha: values["head-sha"],
  checkRunId: values["check-run-id"] || undefined,
  workflowRunId: String(values["workflow-run-id"]),
  workflowRunUrl: values["workflow-run-url"] || undefined,
  autoTests: tests,
  manualTests,
  firmware,
  phases,
  devicesAvailable: DEMO_DEVICES.length,
  devicesExcluded: 0,
  configurationRestored: true,
  firmwareRestored: true,
  scope: "hardware_campaign",
  autoOverall: "PASS",
};

await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "summary.md"), summaryMd());
await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
await writeFile(path.join(outDir, "annotation.json"), JSON.stringify(annotation, null, 2));
await writeFile(path.join(outDir, "ingest-payload.json"), JSON.stringify(ingestPayload, null, 2));

if (values["lab-base-url"]) {
  const headers = { "content-type": "application/json" };
  if (values["lab-token"]) headers.authorization = `Bearer ${values["lab-token"]}`;
  try {
    const res = await fetch(`${labBase}/api/campaigns`, {
      method: "POST",
      headers,
      body: JSON.stringify(ingestPayload),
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
          report.campaign_id = parsed.campaign.id;
          await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
        }
      } catch {
        /* ignore */
      }
    }
  } catch (err) {
    console.warn(`Lab ingest skipped: ${err.message}`);
  }
}

console.log(`Wrote ${outDir}/summary.md (+ report.json, annotation.json)`);
console.log(`manual_pending=${manualPending} overall=${overall} resultUrl=${resultUrl}`);
