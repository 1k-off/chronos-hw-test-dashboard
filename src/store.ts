import {
  DEFAULT_CANDIDATE,
  DEFAULT_RELEASE,
  defaultManualSuite,
  demoAutoTests,
  demoFirmwareRows,
  demoPhases,
} from "./fixtures.js";
import { getDb } from "./db.js";
import { annotationFor, recomputeOverall } from "./summary.js";
import type { Campaign, Env, IngestPayload, ManualTest, TestStatus } from "./types.js";

function uid(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

function rowToCampaign(payload: string): Campaign {
  return JSON.parse(payload) as Campaign;
}

function persist(campaign: Campaign): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO campaigns (id, build_key, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       build_key = excluded.build_key,
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
  ).run(
    campaign.id,
    campaign.buildKey,
    JSON.stringify(campaign),
    campaign.createdAt,
    campaign.updatedAt,
  );
}

export function listCampaigns(): Campaign[] {
  const rows = getDb()
    .prepare(`SELECT payload FROM campaigns ORDER BY updated_at DESC`)
    .all() as Array<{ payload: string }>;
  return rows.map((r) => rowToCampaign(r.payload));
}

export function getCampaign(id: string): Campaign | undefined {
  const row = getDb()
    .prepare(`SELECT payload FROM campaigns WHERE id = ?`)
    .get(id) as { payload: string } | undefined;
  return row ? rowToCampaign(row.payload) : undefined;
}

export function getByBuildKey(buildKey: string): Campaign | undefined {
  const row = getDb()
    .prepare(`SELECT payload FROM campaigns WHERE build_key = ?`)
    .get(buildKey) as { payload: string } | undefined;
  return row ? rowToCampaign(row.payload) : undefined;
}

export function resultUrlFor(env: Env, buildKey: string): string {
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, "");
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
    manualTests: existing ? mergeManuals(existing.manualTests, manualTests) : manualTests,
    autoOverall: payload.autoOverall ?? "PASS",
    overall: "pending",
    gate: "open",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    readyAt: existing?.readyAt,
    readyDispatch: existing?.readyDispatch,
  };

  recomputeOverall(campaign);
  campaign.annotation = annotationFor(campaign);
  persist(campaign);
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
  const c = getCampaign(id);
  if (!c) return undefined;
  const test = c.manualTests.find((t) => t.id === testId || t.name === testId);
  if (!test) return undefined;
  test.status = status;
  test.updatedBy = updatedBy;
  test.updatedAt = new Date().toISOString();
  if (details !== undefined) test.details = details;
  c.updatedAt = test.updatedAt;
  // Clearing manuals after Ready should allow a new Ready cycle.
  if (status !== "PASS") {
    c.readyAt = undefined;
    c.readyDispatch = undefined;
  }
  recomputeOverall(c);
  persist(c);
  return c;
}

export function markReady(
  id: string,
  dispatch?: Campaign["readyDispatch"],
): Campaign | undefined {
  const c = getCampaign(id);
  if (!c) return undefined;
  c.readyAt = new Date().toISOString();
  c.updatedAt = c.readyAt;
  if (dispatch) c.readyDispatch = dispatch;
  recomputeOverall(c);
  persist(c);
  return c;
}

export function seedDemo(env: Env): Campaign {
  return ingestCampaign(env, {
    buildKey: env.DEMO_BUILD_KEY || "esp_node_s/1.5.0.demo",
    candidateVersion: DEFAULT_CANDIDATE,
    releaseVersion: DEFAULT_RELEASE,
    headSha: "demohead0001",
    workflowRunId: "local-demo",
    workflowRunUrl: `${env.PUBLIC_BASE_URL}/`,
    autoOverall: "PASS",
  });
}
