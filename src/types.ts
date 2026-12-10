/** Test result statuses mirrored from SPECTRE / firmware-validation. */
export type TestStatus =
  | "PASS"
  | "FAIL"
  | "BLOCKED"
  | "INFRA_ERROR"
  | "NOT_APPLICABLE"
  | "pending";

export type PhaseName =
  | "provisioning"
  | "tests"
  | "configuration_restoration"
  | "firmware_restoration"
  | "manual_qa";

export interface PhaseCounts {
  phase: PhaseName;
  PASS: number;
  FAIL: number;
  BLOCKED: number;
  INFRA_ERROR: number;
  NOT_APPLICABLE: number;
}

export interface FirmwareRow {
  device: string;
  before: string;
  release: string;
  candidate: string;
}

export interface AutoTest {
  name: string;
  result: TestStatus;
  details: string;
}

export interface ManualTest {
  id: string;
  name: string;
  required: boolean;
  status: TestStatus;
  details?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export type CampaignGate = "open" | "manuals_pending" | "passed" | "failed";

export interface Campaign {
  id: string;
  buildKey: string;
  candidateVersion: string;
  releaseVersion: string;
  headSha: string;
  /** Git branch / ref name (e.g. main, feat/foo) — versions differ by ref. */
  gitRef?: string;
  /** Numeric GitHub Actions run id — Ready re-runs failed jobs on this run. */
  githubRunId?: string;
  checkRunId?: string;
  workflowRunId?: string;
  workflowRunUrl?: string;
  resultUrl: string;
  scope: string;
  devicesAvailable: number;
  devicesExcluded: number;
  configurationRestored: boolean;
  firmwareRestored: boolean;
  phases: PhaseCounts[];
  firmware: FirmwareRow[];
  autoTests: AutoTest[];
  manualTests: ManualTest[];
  autoOverall: "PASS" | "FAIL";
  overall: "PASS" | "FAIL" | "pending";
  gate: CampaignGate;
  createdAt: string;
  updatedAt: string;
  /** ISO time when QA clicked Ready (manuals already PASS). */
  readyAt?: string;
  /** Last Ready action (re-run failed jobs on the same Hardware Validation run). */
  readyDispatch?: {
    ok: boolean;
    at: string;
    message: string;
    workflow?: string;
    status?: number;
    body?: unknown;
  };
  annotation?: FirmwareValidationAnnotation;
}

/** Sample annotation shape for future Portal `validationResultUrl` attach. */
export interface FirmwareValidationAnnotation {
  buildKey: string;
  validationResultUrl: string;
  validationStatus: "PASS" | "FAIL" | "pending";
  validationRunId?: string;
  validatedAt?: string;
  schemaVersion: "lab-demo-1";
}

/** Full CI ingest body — lab stores a copy; it does not invent missing fields. */
export interface IngestPayload {
  buildKey: string;
  candidateVersion: string;
  releaseVersion?: string;
  headSha: string;
  gitRef?: string;
  githubRunId?: string;
  checkRunId?: string;
  workflowRunId?: string;
  workflowRunUrl?: string;
  autoTests: AutoTest[];
  manualTests: Array<Partial<ManualTest> & { id: string; name: string }>;
  firmware: FirmwareRow[];
  phases: PhaseCounts[];
  devicesAvailable?: number;
  devicesExcluded?: number;
  configurationRestored?: boolean;
  firmwareRestored?: boolean;
  scope?: string;
  autoOverall?: "PASS" | "FAIL";
}

export interface Env {
  /** Public lab base URL used in resultUrl / summaries (no trailing slash). */
  PUBLIC_BASE_URL: string;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  CHECK_NAME: string;
  /** workflow file to dispatch on Ready (default conclude-gate.yml). */
  CONCLUDE_WORKFLOW: string;
  /** Shared secret / proof material for Ready → conclude-gate (defaults to LAB_INGEST_TOKEN). */
  READY_SECRET?: string;
  /** Single API token for all /api/* (ingest, reads, manual QA, Ready). */
  LAB_INGEST_TOKEN?: string;
  /** Optional classic PAT fallback when GitHub App is not configured. */
  GITHUB_TOKEN?: string;
  /** GitHub App (preferred for Ready / check patch). */
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  GITHUB_APP_INSTALLATION_ID?: string;
  GITHUB_APP_SLUG?: string;
  LAB_DB_PATH?: string;
}
