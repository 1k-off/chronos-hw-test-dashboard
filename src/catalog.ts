import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import type { AutoTest, FirmwareRow, ManualTest, PhaseCounts, TestStatus } from "./types.js";

/** SPECTRE-shaped bench.yaml (chronos_validation load_config). */
export interface BenchConfig {
  schema_version: number;
  server: Record<string, unknown>;
  devices: string[];
}

export interface ManualQaFile {
  schemaVersion?: number;
  manual: Array<{
    id: string;
    name: string;
    required: boolean;
    details: string;
  }>;
}

export interface MockDefaults {
  releaseVersion: string;
  candidateVersion: string;
  buildKey: string;
  hardwareProfile: string;
  securityProfile: string;
  scope: string;
}

export interface HardwareValidationBundle {
  bench: BenchConfig;
  runner: { repository: string; commit: string; demo?: boolean; mock_cli?: string; notes?: string };
  defaults: MockDefaults;
  policy: Record<string, unknown>;
  manualQa: ManualQaFile;
  hardwareValidationRoot: string;
  manualQaPath: string;
}

let cached: HardwareValidationBundle | undefined;

function repoRootFromHere(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "..");
}

function hvRoot(): string {
  if (process.env.HARDWARE_VALIDATION_DIR?.trim()) {
    return path.resolve(process.env.HARDWARE_VALIDATION_DIR.trim());
  }
  return path.join(repoRootFromHere(), ".github", "hardware-validation");
}

function manualQaFilePath(): string {
  if (process.env.MANUAL_QA_PATH?.trim()) {
    return path.resolve(process.env.MANUAL_QA_PATH.trim());
  }
  return path.join(repoRootFromHere(), "lab", "manual-qa.json");
}

function mockRoot(): string {
  return path.join(repoRootFromHere(), "mock_validation");
}

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

/** Load SPECTRE bench/runner + demo app manuals + mock runner defaults. */
export function loadHardwareValidation(): HardwareValidationBundle {
  if (cached) return cached;
  const root = hvRoot();
  const benchPath = path.join(root, "bench.yaml");
  const bench = parseYaml(readFileSync(benchPath, "utf8")) as BenchConfig;
  if (bench?.schema_version !== 1 || !Array.isArray(bench.devices) || !bench.server) {
    throw new Error(`${benchPath}: expected schema_version: 1, server, devices (SPECTRE bench shape)`);
  }
  for (const id of bench.devices) {
    if (typeof id !== "string" || !/^\d+$/.test(id)) {
      throw new Error(`${benchPath}: devices must be decimal ID strings`);
    }
  }
  const manualPath = manualQaFilePath();
  const manualQa = readJson<ManualQaFile>(manualPath);
  if (!manualQa?.manual?.length) {
    throw new Error(`${manualPath}: demo manual QA catalog required`);
  }
  const bundle: HardwareValidationBundle = {
    hardwareValidationRoot: root,
    manualQaPath: manualPath,
    bench,
    runner: readJson(path.join(root, "runner.json")),
    defaults: readJson(path.join(mockRoot(), "defaults.json")),
    policy: readJson(path.join(mockRoot(), "policy.json")),
    manualQa,
  };
  cached = bundle;
  return bundle;
}

/** @deprecated alias */
export function loadCatalog(): HardwareValidationBundle {
  return loadHardwareValidation();
}

/** Mirror chronos_validation.core.Report.stage for dashboard display. */
export function reportStage(name: string): string {
  const prefix = name.split("/")[0];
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

export function catalogDevices(bundle = loadHardwareValidation()): string[] {
  return [...bundle.bench.devices];
}

/**
 * Mock automatic results — same naming as mock_validation/plan.mjs remote suite.
 * Real SPECTRE generates these via chronos_validation Campaign.run + Report.add.
 */
export function expandAutoTests(
  bundle = loadHardwareValidation(),
  release = bundle.defaults.releaseVersion,
  candidate = bundle.defaults.candidateVersion,
): AutoTest[] {
  const devices = bundle.bench.devices;
  const profile = bundle.defaults.hardwareProfile;
  const rows: AutoTest[] = [
    {
      name: "bench_standby/before",
      result: "PASS",
      details: `${devices.length} device(s) in standby`,
    },
  ];
  for (const id of devices) {
    rows.push(
      {
        name: `release/${id}`,
        result: "PASS",
        details: `cached dev tag ${release} for ${profile}`,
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
    );
  }
  // Compact mock of make_plan ranging cases (first owner layouts @ 10Hz).
  const owner = [...devices]
    .map(String)
    .sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0))[0];
  for (const mode of ["twr", "fast_twr", "tdoa"]) {
    rows.push({
      name: `one_tag-0-${mode}-10`,
      result: "PASS",
      details: `mocked ranging ${mode} @ 10Hz (owner ${owner})`,
    });
  }
  rows.push({ name: "messaging", result: "PASS", details: "destination payload verified; mocked" });
  for (const id of devices) {
    rows.push(
      {
        name: `configuration/${id}`,
        result: "PASS",
        details: "valid roundtrip and invalid update rejection",
      },
      {
        name: `standby_wake/${id}`,
        result: "PASS",
        details: "ranging enabled",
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
      {
        name: `restore/${id}`,
        result: "PASS",
        details: "configuration restored",
      },
    );
  }
  return rows;
}

export function expandManualTests(
  bundle = loadHardwareValidation(),
  status: TestStatus = "pending",
): ManualTest[] {
  return bundle.manualQa.manual.map((m) => ({
    id: m.id,
    name: m.name,
    required: Boolean(m.required),
    status,
    details: m.details,
  }));
}

export function expandFirmwareRows(
  bundle = loadHardwareValidation(),
  release = bundle.defaults.releaseVersion,
  candidate = bundle.defaults.candidateVersion,
): FirmwareRow[] {
  return bundle.bench.devices.map((device) => ({
    device,
    before: release,
    release,
    candidate,
  }));
}

export function expandPhases(autoCount: number, bundle = loadHardwareValidation()): PhaseCounts[] {
  // Approximate SPECTRE stage buckets from mocked auto name prefixes.
  const autos = expandAutoTests(bundle);
  const empty = () => ({ PASS: 0, FAIL: 0, BLOCKED: 0, INFRA_ERROR: 0, NOT_APPLICABLE: 0 });
  const buckets: Record<string, ReturnType<typeof empty>> = {
    provisioning: empty(),
    tests: empty(),
    configuration_restoration: empty(),
    firmware_restoration: empty(),
    manual_qa: empty(),
  };
  for (const t of autos) {
    const stage = reportStage(t.name);
    const b = buckets[stage] ?? buckets.tests;
    if (t.result === "PASS") b.PASS += 1;
  }
  void autoCount;
  return [
    { phase: "provisioning", ...buckets.provisioning },
    { phase: "tests", ...buckets.tests },
    { phase: "configuration_restoration", ...buckets.configuration_restoration },
    { phase: "firmware_restoration", ...buckets.firmware_restoration },
    { phase: "manual_qa", ...buckets.manual_qa },
  ];
}
