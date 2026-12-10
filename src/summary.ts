import type { Campaign, FirmwareValidationAnnotation, TestStatus } from "./types.ts";

function boldStatus(s: TestStatus | string): string {
  return `**${s}**`;
}

/** SPECTRE-like summary.md for Step Summary / check output / dashboard. */
export function renderSummaryMarkdown(c: Campaign): string {
  const lines: string[] = [
    "# Hardware validation",
    "",
    `Result: ${boldStatus(c.overall)}`,
    "",
    `Scope: ${c.scope}`,
    "",
    `Devices: ${c.devicesAvailable} available, ${c.devicesExcluded} excluded.`,
    `Configuration restored: ${c.configurationRestored}. Firmware restored: ${c.firmwareRestored}.`,
    "",
    `Build key: \`${c.buildKey}\``,
    `Result page: ${c.resultUrl}`,
    `Gate: \`${c.gate}\` (auto=${c.autoOverall})`,
    "",
    "| Phase | PASS | FAIL | BLOCKED | INFRA_ERROR | NOT_APPLICABLE |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const p of c.phases) {
    lines.push(
      `| ${p.phase} | ${p.PASS} | ${p.FAIL} | ${p.BLOCKED} | ${p.INFRA_ERROR} | ${p.NOT_APPLICABLE} |`,
    );
  }

  lines.push("", "## Excluded devices", "", "None.", "", "## Firmware", "");
  lines.push("| Device | Before | Release | Candidate |");
  lines.push("| --- | --- | --- | --- |");
  for (const row of c.firmware) {
    lines.push(`| ${row.device} | ${row.before} | ${row.release} | ${row.candidate} |`);
  }

  lines.push("", "## Results", "");
  lines.push("| Test | Result | Details |");
  lines.push("| --- | --- | --- |");
  for (const t of c.autoTests) {
    lines.push(`| ${t.name} | ${t.result} | ${t.details} |`);
  }
  lines.push("", "### Manual QA", "");
  lines.push("| Test | Required | Result | Details |");
  lines.push("| --- | --- | --- | --- |");
  for (const t of c.manualTests) {
    lines.push(
      `| ${t.name} | ${t.required ? "yes" : "no"} | ${t.status} | ${t.details ?? ""} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** Compact report.json (schema 2-ish) for artifacts. */
export function renderReportJson(c: Campaign): Record<string, unknown> {
  return {
    schema_version: 2,
    demo: true,
    campaign_id: c.id,
    build_key: c.buildKey,
    summary: {
      overall: c.overall,
      auto_overall: c.autoOverall,
      gate: c.gate,
      counts: {
        auto: c.autoTests.length,
        manual: c.manualTests.length,
        manual_pending: c.manualTests.filter((t) => t.required && t.status === "pending")
          .length,
      },
      stages: c.phases,
    },
    firmware_under_test: {
      fw: c.candidateVersion,
      hardwareProfile: "esp32s3_spectre_node",
      securityProfile: "unsigned",
    },
    firmware: c.firmware.map((f) => ({
      device: f.device,
      before: f.before,
      previous: f.release,
      candidate: f.candidate,
    })),
    results: [
      ...c.autoTests.map((t) => ({
        name: t.name,
        stage: "tests",
        status: t.result,
        detail: t.details,
        kind: "automatic",
      })),
      ...c.manualTests.map((t) => ({
        name: t.name,
        stage: "manual_qa",
        status: t.status,
        detail: t.details ?? "",
        kind: "manual",
        required: t.required,
      })),
    ],
    result_url: c.resultUrl,
  };
}

export function annotationFor(c: Campaign): FirmwareValidationAnnotation {
  return {
    buildKey: c.buildKey,
    validationResultUrl: c.resultUrl,
    validationStatus: c.overall === "PASS" ? "PASS" : c.overall === "FAIL" ? "FAIL" : "pending",
    validationRunId: c.workflowRunId ?? c.id,
    validatedAt: c.overall === "PASS" ? c.updatedAt : undefined,
    schemaVersion: "lab-demo-1",
  };
}

export function manualsGateOpen(c: Campaign): boolean {
  return c.manualTests.some((t) => t.required && t.status !== "PASS");
}

export function recomputeOverall(c: Campaign): void {
  const autoFail = c.autoOverall === "FAIL" || c.autoTests.some((t) => t.result === "FAIL");
  const requiredManualFail = c.manualTests.some(
    (t) => t.required && (t.status === "FAIL" || t.status === "BLOCKED" || t.status === "INFRA_ERROR"),
  );
  const requiredPending = c.manualTests.some((t) => t.required && t.status === "pending");

  const manualPhase = c.phases.find((p) => p.phase === "manual_qa");
  if (manualPhase) {
    manualPhase.PASS = c.manualTests.filter((t) => t.status === "PASS").length;
    manualPhase.FAIL = c.manualTests.filter((t) => t.status === "FAIL").length;
    manualPhase.BLOCKED = c.manualTests.filter((t) => t.status === "BLOCKED").length;
    manualPhase.INFRA_ERROR = c.manualTests.filter((t) => t.status === "INFRA_ERROR").length;
    manualPhase.NOT_APPLICABLE = c.manualTests.filter(
      (t) => t.status === "NOT_APPLICABLE" || (!t.required && t.status === "pending"),
    ).length;
  }

  if (autoFail || requiredManualFail) {
    c.overall = "FAIL";
    c.gate = "failed";
  } else if (requiredPending) {
    c.overall = "pending";
    c.gate = "manuals_pending";
  } else {
    c.overall = "PASS";
    c.gate = "passed";
  }
  c.annotation = annotationFor(c);
}
