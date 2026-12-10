import { getDb } from "./db.ts";
import { annotationFor, recomputeOverall } from "./summary.ts";
import type { Campaign, Env, IngestPayload, ManualTest, TestStatus } from "./types.ts";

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
  // Latest campaign for this buildKey (Studio resultUrl compatibility).
  const rows = listCampaigns().filter((c) => c.buildKey === buildKey);
  return rows[0];
}

export function getByGithubRunId(githubRunId: string): Campaign | undefined {
  return listCampaigns().find((c) => c.githubRunId === githubRunId);
}

export function findExistingCampaign(payload: IngestPayload): Campaign | undefined {
  // One campaign per Actions run when githubRunId is present.
  if (payload.githubRunId) {
    return getByGithubRunId(payload.githubRunId);
  }
  // Local / legacy ingest without run id: reuse latest matching buildKey+gitRef.
  if (payload.gitRef) {
    return listCampaigns().find((c) => c.buildKey === payload.buildKey && c.gitRef === payload.gitRef);
  }
  return getByBuildKey(payload.buildKey);
}

export function versionUrlFor(env: Env, campaignId: string): string {
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  return `${base}/versions/${encodeURIComponent(campaignId)}`;
}

export function resultUrlFor(env: Env, buildKey: string): string {
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  return `${base}/results/${encodeURIComponent(buildKey)}`;
}

/**
 * Persist a CI ingest payload as-is. Lab never invents tests/devices/phases —
 * those come from mock_supervise / Actions only.
 * Identity: prefer githubRunId (one campaign per Actions run).
 */
export function ingestCampaign(env: Env, payload: IngestPayload): Campaign {
  const now = new Date().toISOString();
  const buildKey = payload.buildKey;
  const candidate = payload.candidateVersion;
  const release = payload.releaseVersion ?? "";
  const autoTests = payload.autoTests ?? [];
  const firmware = payload.firmware ?? [];
  const phases = payload.phases ?? [];
  const manualTests: ManualTest[] = (payload.manualTests ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    required: m.required ?? true,
    status: (m.status as TestStatus) ?? "pending",
    details: m.details,
    updatedBy: m.updatedBy,
    updatedAt: m.updatedAt,
  }));

  const existing = findExistingCampaign(payload);
  const id = existing?.id ?? uid();
  const campaign: Campaign = {
    id,
    buildKey,
    candidateVersion: candidate,
    releaseVersion: release,
    headSha: payload.headSha,
    gitRef: payload.gitRef ?? existing?.gitRef,
    githubRunId: payload.githubRunId ?? existing?.githubRunId,
    checkRunId: payload.checkRunId ?? existing?.checkRunId,
    workflowRunId: payload.workflowRunId ?? existing?.workflowRunId,
    workflowRunUrl: payload.workflowRunUrl ?? existing?.workflowRunUrl,
    resultUrl: versionUrlFor(env, id),
    scope: payload.scope ?? "hardware_campaign",
    devicesAvailable: payload.devicesAvailable ?? firmware.length,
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
  // Studio-facing annotation still exposes stable /results/{buildKey} plus version URL.
  if (campaign.annotation) {
    campaign.annotation.validationResultUrl = resultUrlFor(env, buildKey);
  }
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
