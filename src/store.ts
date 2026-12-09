import {
  DEFAULT_CANDIDATE,
  DEFAULT_RELEASE,
  defaultManualSuite,
  demoAutoTests,
  demoFirmwareRows,
  demoPhases,
} from "./fixtures";
import { annotationFor, recomputeOverall } from "./summary";
import type { Campaign, Env, IngestPayload, ManualTest, TestStatus } from "./types";

/** Process-local campaign store (demo). Resets when the Worker isolate restarts. */
const campaigns = new Map<string, Campaign>();
const byBuildKey = new Map<string, string>();

function uid(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export function listCampaigns(): Campaign[] {
  return [...campaigns.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getCampaign(id: string): Campaign | undefined {
  return campaigns.get(id);
}

export function getByBuildKey(buildKey: string): Campaign | undefined {
  const id = byBuildKey.get(buildKey);
  return id ? campaigns.get(id) : undefined;
}

export function resultUrlFor(env: Env, buildKey: string): string {
  const base = env.LAB_PUBLIC_BASE_URL.replace(/\/$/, "");
  return `${base}/results/${encodeURIComponent(buildKey)}`;
}

export function ingestCampaign(env: Env, payload: IngestPayload): Campaign {
  const now = new Date().toISOString();
  const release = payload.releaseVersion ?? DEFAULT_RELEASE;
  const candidate = payload.candidateVersion || DEFAULT_CANDIDATE;
  const buildKey = payload.buildKey || env.DEMO_BUILD_KEY;
  const autoTests = payload.autoTests?.length
    ? payload.autoTests
    : demoAutoTests(release, candidate);
  const firmware = payload.firmware?.length
    ? payload.firmware
    : demoFirmwareRows(release, candidate);
  const phases = payload.phases?.length ? payload.phases : demoPhases(autoTests.length);

  const manualTests: ManualTest[] = payload.manualTests?.length
    ? payload.manualTests.map((m) => ({
        id: m.id,
        name: m.name,
        required: m.required ?? true,
        status: (m.status as TestStatus) ?? "pending",
        details: m.details,
        updatedBy: m.updatedBy,
        updatedAt: m.updatedAt,
      }))
    : defaultManualSuite();

  const existing = getByBuildKey(buildKey);
  const id = existing?.id ?? uid();
  const campaign: Campaign = {
    id,
    buildKey,
    candidateVersion: candidate,
    releaseVersion: release,
    headSha: payload.headSha || "0000000demo",
    checkRunId: payload.checkRunId ?? existing?.checkRunId,
    workflowRunId: payload.workflowRunId ?? existing?.workflowRunId,
    workflowRunUrl: payload.workflowRunUrl ?? existing?.workflowRunUrl,
    resultUrl: resultUrlFor(env, buildKey),
    scope: payload.scope ?? "hardware_campaign",
    devicesAvailable: payload.devicesAvailable ?? 5,
    devicesExcluded: payload.devicesExcluded ?? 0,
    configurationRestored: payload.configurationRestored ?? true,
    firmwareRestored: payload.firmwareRestored ?? true,
    phases,
    firmware,
    autoTests,
    manualTests: existing
      ? mergeManuals(existing.manualTests, manualTests)
      : manualTests,
    autoOverall: payload.autoOverall ?? "PASS",
    overall: "pending",
    gate: "open",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  recomputeOverall(campaign);
  campaign.annotation = annotationFor(campaign);
  campaigns.set(id, campaign);
  byBuildKey.set(buildKey, id);
  return campaign;
}

function mergeManuals(prev: ManualTest[], incoming: ManualTest[]): ManualTest[] {
  const map = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) {
    const old = map.get(m.id);
    if (old && old.status !== "pending" && m.status === "pending") {
      map.set(m.id, old);
    } else {
      map.set(m.id, { ...old, ...m });
    }
  }
  return [...map.values()];
}

export function updateManual(
  id: string,
  testId: string,
  status: TestStatus,
  updatedBy = "qa",
  details?: string,
): Campaign | undefined {
  const c = campaigns.get(id);
  if (!c) return undefined;
  const test = c.manualTests.find((t) => t.id === testId || t.name === testId);
  if (!test) return undefined;
  test.status = status;
  test.updatedBy = updatedBy;
  test.updatedAt = new Date().toISOString();
  if (details !== undefined) test.details = details;
  c.updatedAt = test.updatedAt;
  recomputeOverall(c);
  return c;
}

export function seedDemo(env: Env): Campaign {
  return ingestCampaign(env, {
    buildKey: env.DEMO_BUILD_KEY || "esp_node_s/1.5.0.demo",
    candidateVersion: DEFAULT_CANDIDATE,
    releaseVersion: DEFAULT_RELEASE,
    headSha: "demohead0001",
    workflowRunId: "local-demo",
    workflowRunUrl: `${env.LAB_PUBLIC_BASE_URL}/`,
    autoOverall: "PASS",
  });
}
