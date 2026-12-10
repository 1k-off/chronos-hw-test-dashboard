/**
 * Mock chronos_validation plan + Report.write() for the demo.
 * Automatic names/stages follow firmware-validation Report.stage() + remote-suite rows.
 */

/** Mirror chronos_validation.core.Report.stage */
export function reportStage(name) {
  const prefix = String(name).split("/")[0];
  if (
    ["release", "provisioning", "provisioning_preflight", "firmware_install", "preflight", "bench_standby"].includes(
      prefix,
    )
  ) {
    return "provisioning";
  }
  if (prefix === "firmware_restore") return "firmware_restoration";
  if (
    [
      "restore",
      "recovery",
      "window_recovery",
      "matrix_restoration",
      "service_cleanup",
      "screen_cleanup",
      "contract_restore",
      "offline_recovery",
      "standby_idle",
    ].includes(prefix)
  ) {
    return "configuration_restoration";
  }
  if (prefix === "campaign") return "campaign";
  if (prefix === "manual") return "manual_qa";
  return "tests";
}

const STATUSES = ["PASS", "FAIL", "BLOCKED", "INFRA_ERROR", "NOT_APPLICABLE"];

function makePlan(devices, suite) {
  const ids = [...devices]
    .map(String)
    .sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
  const frequencies = suite === "extended" ? [5, 10, 20] : [10];
  const cases = [];
  for (let index = 0; index < ids.length; index++) {
    const owner = ids[index];
    const rest = ids.slice(index + 1).concat(ids.slice(0, index));
    const layouts = [["one_tag", [owner].concat(rest.slice(0, -1)), [], rest.slice(-1)]];
    if (index === 0) {
      layouts.push(["all_dynamic", [], ids, []]);
      if (ids.length >= 4) layouts.push(["two_tags", [owner].concat(rest.slice(0, -2)), [], rest.slice(-2)]);
      if (ids.length >= 5) {
        layouts.push(["mixed", [owner].concat(rest.slice(1, -2)), rest.slice(0, 1), rest.slice(-2)]);
      }
    }
    for (const [name, anchors, dynamic, tags] of layouts) {
      const scenario = {
        name: `${name}-${index}`,
        mesh: {
          id: owner,
          anchorIds: anchors,
          dynamicAnchorIds: dynamic,
          tagIds: tags,
        },
        roles: Object.fromEntries(ids.map((i) => [i, tags.includes(i) ? "tag" : "anchor"])),
      };
      for (const mode of ["twr", "fast_twr", "tdoa"]) {
        for (const hz of frequencies) {
          cases.push({
            id: `${scenario.name}-${mode}-${hz}`,
            scenario,
            mode,
            frequency: hz,
          });
        }
      }
    }
  }
  return { schema_version: 1, suite, devices: ids, cases };
}

/** Remote-suite style automatic results (mocked PASS). */
function automaticResults(devices, release, candidate, hardwareProfile, suite, plan) {
  const rows = [];
  const add = (name, detail) =>
    rows.push({
      name,
      stage: reportStage(name),
      status: "PASS",
      detail,
      kind: "automatic",
      timestamp: Date.now() / 1000,
    });

  add("bench_standby/before", `${devices.length} device(s) in standby`);
  for (const id of devices) {
    add(`release/${id}`, `cached dev tag ${release} for ${hardwareProfile}`);
    add(`provisioning_preflight/${id}`, "restoration release cached; unsigned hardware verified");
    add(`firmware_install/${id}`, `candidate firmware version verified (${candidate})`);
  }
  // RF matrix cases from make_plan (remote suite runs these after MQTT-only setup).
  if (suite !== "contracts") {
    for (const job of plan.cases.slice(0, suite === "extended" ? plan.cases.length : Math.min(9, plan.cases.length))) {
      add(job.id, `mocked ranging ${job.mode} @ ${job.frequency}Hz`);
    }
    add("messaging", "destination payload verified; mocked");
  }
  for (const id of devices) {
    add(`configuration/${id}`, "valid roundtrip and invalid update rejection");
    add(`standby_wake/${id}`, "ranging enabled");
    add(`standby_idle/${id}`, "radio idle");
    add(`firmware_restore/${id}`, "restoration release firmware version verified");
    add(`restore/${id}`, "configuration restored");
  }
  if (suite === "contracts" || suite === "comprehensive") {
    add("contract/demo/mqtt/configuration/dev.logLevel/change_restore", "mocked contract pass");
  }
  return rows;
}

function cell(value) {
  return String(value).replace(/\|/g, "/").replace(/\n/g, " ");
}

function stageCounts(results) {
  const stages = {};
  for (const row of results) {
    const stage = row.stage || reportStage(row.name);
    stages[stage] ??= Object.fromEntries(STATUSES.map((s) => [s, 0]));
    if (stages[stage][row.status] !== undefined) stages[stage][row.status] += 1;
  }
  return stages;
}

export function buildMockCampaign(opts) {
  const {
    suite,
    devices,
    defaults,
    policy,
    runner,
    runId,
    headSha,
    checkRunId,
    workflowRunUrl,
    githubRunId,
    gitRef,
    labBase,
    manuals,
    manualsAllPass,
  } = opts;

  const plan = makePlan(devices, suite);
  const autoRows = automaticResults(
    devices,
    defaults.releaseVersion,
    defaults.candidateVersion,
    defaults.hardwareProfile,
    suite,
    plan,
  );

  const manualStatus = manualsAllPass ? "PASS" : "pending";
  const manualRows = (manuals || []).map((m) => ({
    name: m.name,
    stage: "manual_qa",
    status: manualStatus,
    detail: m.details || "",
    kind: "manual",
    required: Boolean(m.required),
    id: m.id,
    timestamp: Date.now() / 1000,
  }));

  const results = [...autoRows, ...manualRows];
  const stages = stageCounts(results);
  const manualPending = manualRows.filter((t) => t.required && t.status === "pending").length;
  const overall = manualsAllPass ? "PASS" : manualPending > 0 ? "pending" : "PASS";
  const gate = overall === "PASS" ? "passed" : "manuals_pending";
  const buildKey = defaults.buildKey;
  const resultUrl = `${labBase.replace(/\/$/, "")}/results/${encodeURIComponent(buildKey)}`;

  const firmware = Object.fromEntries(
    devices.map((device) => [
      device,
      {
        before: defaults.releaseVersion,
        previous: { release: { tag: defaults.releaseVersion } },
        candidate: { version: defaults.candidateVersion },
      },
    ]),
  );

  const report = {
    schema_version: 2,
    demo: true,
    suite,
    started: Date.now() / 1000 - 12,
    finished: Date.now() / 1000,
    scope: defaults.scope,
    plan,
    policy,
    runner_pin: { repository: runner.repository, commit: runner.commit },
    campaign_id: `ci-${runId}`,
    available: devices,
    excluded: {},
    restored: true,
    firmware_restored: true,
    firmware_before: Object.fromEntries(devices.map((d) => [d, defaults.releaseVersion])),
    firmware,
    firmware_under_test: Object.fromEntries(
      devices.map((d) => [
        d,
        {
          fw: defaults.candidateVersion,
          hardwareProfile: defaults.hardwareProfile,
          securityProfile: defaults.securityProfile,
        },
      ]),
    ),
    results: results.map(({ name, stage, status, detail, timestamp, evidence }) => ({
      name,
      stage,
      status: status === "pending" ? "NOT_APPLICABLE" : status,
      detail,
      evidence: evidence ?? null,
      timestamp,
    })),
    summary: {
      overall: overall === "pending" ? "RUNNING" : overall,
      auto_overall: "PASS",
      gate,
      counts: {
        ...Object.fromEntries(STATUSES.map((s) => [s, results.filter((r) => (r.status === "pending" ? "NOT_APPLICABLE" : r.status) === s).length])),
        auto: autoRows.length,
        manual: manualRows.length,
        manual_pending: manualPending,
      },
      stages,
      available: devices.length,
      excluded: 0,
      duration_seconds: 12,
    },
    result_url: resultUrl,
  };

  // Lab ingest keeps pending manuals (NOT_APPLICABLE in SPECTRE junit for unfinished optional is different;
  // demo gate needs explicit pending for required manuals).
  const autoTests = autoRows.map((r) => ({
    name: r.name,
    result: r.status,
    details: r.detail,
    stage: r.stage,
  }));
  const manualTests = manualRows.map((m) => ({
    id: m.id,
    name: m.name,
    required: m.required,
    status: m.status,
    details: m.detail,
  }));

  const phaseOrder = [
    "provisioning",
    "tests",
    "configuration_restoration",
    "firmware_restoration",
    "manual_qa",
  ];
  const phases = phaseOrder.map((phase) => {
    const c = stages[phase] || Object.fromEntries(STATUSES.map((s) => [s, 0]));
    return {
      phase,
      PASS: c.PASS || 0,
      FAIL: c.FAIL || 0,
      BLOCKED: c.BLOCKED || 0,
      INFRA_ERROR: c.INFRA_ERROR || 0,
      NOT_APPLICABLE: (c.NOT_APPLICABLE || 0) + (phase === "manual_qa" ? manualPending : 0),
    };
  });

  const lines = [
    "# Hardware validation",
    "",
    `Result: **${overall === "pending" ? "RUNNING" : overall}**`,
    "",
    `Scope: ${defaults.scope}`,
    "",
    `Devices: ${devices.length} available, 0 excluded.`,
    "Configuration restored: True. Firmware restored: True.",
    "",
    `Build key: \`${buildKey}\``,
    `Result page: ${resultUrl}`,
    `Gate: \`${gate}\` (auto=PASS, suite=${suite})`,
    "",
    `| Phase | ${STATUSES.join(" | ")} |`,
    `| --- | ${STATUSES.map(() => "---:").join(" | ")} |`,
  ];
  for (const p of phases) {
    lines.push(
      `| ${p.phase} | ${p.PASS} | ${p.FAIL} | ${p.BLOCKED} | ${p.INFRA_ERROR} | ${p.NOT_APPLICABLE} |`,
    );
  }
  lines.push("", "## Excluded devices", "", "None.", "", "## Firmware", "");
  lines.push("| Device | Before | Release | Candidate |");
  lines.push("| --- | --- | --- | --- |");
  for (const device of devices) {
    lines.push(
      `| ${device} | ${defaults.releaseVersion} | ${defaults.releaseVersion} | ${defaults.candidateVersion} |`,
    );
  }
  lines.push("", "## Results", "");
  lines.push("| Test | Result | Details |");
  lines.push("| --- | --- | --- |");
  for (const r of autoRows) {
    lines.push(`| ${cell(r.name)} | ${r.status} | ${cell(r.detail)} |`);
  }
  if (manualRows.length) {
    lines.push("", "### Manual QA", "");
    lines.push("| Test | Required | Result | Details |");
    lines.push("| --- | --- | --- | --- |");
    for (const t of manualRows) {
      lines.push(`| ${cell(t.name)} | ${t.required ? "yes" : "no"} | ${t.status} | ${cell(t.detail)} |`);
    }
  }
  lines.push("");

  const junitCases = results
    .map((r) => {
      const status = r.status === "pending" ? "NOT_APPLICABLE" : r.status;
      let body = "";
      if (["FAIL", "BLOCKED", "INFRA_ERROR"].includes(status)) {
        body = `<failure type="${status}" message="${cell(r.detail)}"/>`;
      } else if (status === "NOT_APPLICABLE" || status === "pending") {
        body = `<skipped message="${cell(r.detail)}"/>`;
      }
      return `<testcase classname="${r.stage}" name="${cell(r.name)}">${body}</testcase>`;
    })
    .join("");
  const junitXml = `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="spectre_hardware" tests="${results.length}">${junitCases}</testsuite>\n`;

  const annotation = {
    buildKey,
    validationResultUrl: resultUrl,
    validationStatus: overall === "PASS" ? "PASS" : overall === "FAIL" ? "FAIL" : "pending",
    validationRunId: String(runId),
    validatedAt: overall === "PASS" ? new Date().toISOString() : undefined,
    schemaVersion: "lab-demo-1",
  };

  const ingestPayload = {
    buildKey,
    candidateVersion: defaults.candidateVersion,
    releaseVersion: defaults.releaseVersion,
    headSha,
    gitRef: gitRef || undefined,
    githubRunId: githubRunId ? String(githubRunId) : undefined,
    checkRunId: checkRunId || undefined,
    workflowRunId: String(runId),
    workflowRunUrl: workflowRunUrl || undefined,
    autoTests,
    manualTests,
    firmware: devices.map((device) => ({
      device,
      before: defaults.releaseVersion,
      release: defaults.releaseVersion,
      candidate: defaults.candidateVersion,
    })),
    phases,
    devicesAvailable: devices.length,
    devicesExcluded: 0,
    configurationRestored: true,
    firmwareRestored: true,
    scope: defaults.scope,
    autoOverall: "PASS",
  };

  return { summaryMd: lines.join("\n"), report, annotation, ingestPayload, junitXml, plan };
}
