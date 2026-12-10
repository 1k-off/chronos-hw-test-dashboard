import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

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

/** Load SPECTRE bench/runner + manual QA catalog + mock runner defaults (read-only). */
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
    throw new Error(`${manualPath}: manual QA catalog required`);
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
