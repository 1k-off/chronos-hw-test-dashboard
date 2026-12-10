# chronos-hw-test-dashboard

**Mocked** Chronos firmware hardware-validation lab + QA dashboard.

Mirrors the SPECTRE `hardware-validation` shape (select → hardware → report, `hardware-validation-gate` check, SPECTRE-like `summary.md`) with **no real devices**. Required manual tests live in a Node HTTP lab service backed by **SQLite**; unfinished manuals keep the gate at **failure** until QA marks them PASS and clicks **Ready**.

Intended GitHub remote: [`1k-off/chronos-hw-test-dashboard`](https://github.com/1k-off/chronos-hw-test-dashboard) (private preferred).

> **Note:** The Cloudflare Workers / wrangler path was dropped. Run with **Podman/Docker** (preferred) or plain Node ≥22.5 (`node:sqlite`).

## Quick start (Podman / Docker)

```bash
cp .env.example .env
podman compose up --build
# or: docker compose up --build
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787) → sign in with `LAB_INGEST_TOKEN` (local demo: `demo-ingest-token`). The dashboard stays empty until CI (or local `mock_supervise`) **ingests** a pipeline run.

SQLite is stored on the `lab-sqlite` volume (`LAB_DB_PATH=/data/lab.sqlite`). It holds a **copy of test statuses for ingested campaigns only** — catalog/tests stay in the repo. Statuses **survive container restarts**.

## Quick start (Node, no container)

```bash
npm install
cp .env.example .env   # recommended; server also defaults demo tokens if unset
npm run build && npm start
# or iterative: npm run dev
# DB file: ./data/lab.sqlite
```

| Action | How |
| --- | --- |
| List campaigns | `GET /api/campaigns` + `LAB_INGEST_TOKEN` |
| Hardware-validation files | `GET /api/hardware-validation` (alias `/api/catalog`) + `LAB_INGEST_TOKEN` |
| Ingest CI results | `POST /api/campaigns` + `Authorization: Bearer $LAB_INGEST_TOKEN` (or `X-API-Token` / `X-Lab-Token`) |
| Update manual test | `PATCH /api/campaigns/:id/manual/:testId` `{ "status": "PASS" }` + `Authorization: Bearer $LAB_INGEST_TOKEN` |
| Ready (dispatch conclude) | `POST /api/campaigns/:id/ready` + QA bearer |
| Result page (Studio-ready URL) | `/results/esp_node_s%2F1.5.0.demo` (HTML, no API token) |
| Annotation JSON | `/api/campaigns/:id/annotation` + `LAB_INGEST_TOKEN` |
| Conclude (alias of Ready + optional direct check patch) | `POST /api/campaigns/:id/conclude` + QA bearer |

Unauthenticated `/api/*` returns **401 JSON**. Browser UI uses `/login` + HttpOnly `lab_auth` cookie (same `LAB_INGEST_TOKEN`); CI keeps sending Bearer / `X-API-Token`.

Generate a local summary artifact without the lab service:

```bash
npm run mock:summary
# → build/validation-ci/{summary.md,report.json,annotation.json}
# Uses .github/hardware-validation/
```

## Hardware validation files (SPECTRE layout)

Per SPECTRE: **no checked-in automatic test-name YAML** in the product repo.

```text
.github/hardware-validation/
  bench.yaml       # schema_version:1 + server + devices only
  runner.json      # pin to Chronos-Samples/firmware-validation@commit (demo uses mock CLI)

mock_validation/                 # stub chronos_validation plan + policy
scripts/mock_supervise.mjs       # same contract as: python -m chronos_validation supervise
lab/manual-qa.json               # demo-only manual QA (not a SPECTRE file)
```

CI runs:

```bash
node scripts/mock_supervise.mjs \
  --config .github/hardware-validation/bench.yaml \
  --suite remote \
  --output build/validation-ci
```

That writes `summary.md` + `report.json` (schema **2**) with `results[].name/stage/status` matching firmware-validation `Report` stages (`provisioning`, `tests`, `configuration_restoration`, `firmware_restoration`). Manual rows come from `lab/manual-qa.json` for the lab gate only.

## SQLite schema

Single table (campaign document stored as JSON for demo flexibility):

```sql
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY NOT NULL,
  build_key TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL,          -- full Campaign JSON (autos, manuals, gate, readyAt, …)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

Engine: Node built-in `node:sqlite` (`DatabaseSync`). Path: `LAB_DB_PATH` (compose: `/data/lab.sqlite` on volume `lab-sqlite`).

## Ready → GitHub mechanism

Statuses are **not** pushed into git. Durable flow:

```text
CI hardware-validation.yml
  → mocked autos from mock_supervise + bench devices (PASS)
  → POST /api/campaigns (ingest run statuses + pending manuals into SQLite)
  → report job fails / check conclusion=failure while required manuals pending

QA dashboard
  → PATCH manuals to PASS (SQLite)
  → click Ready → POST /api/campaigns/:id/ready

Lab service Ready handler
  → requires gate=passed
  → HMAC ready_proof (READY_SECRET or LAB_INGEST_TOKEN)
  → GitHub API workflow_dispatch on conclude-gate.yml
       inputs: lab_campaign_id, check_run_id, build_key, head_sha, ready_proof
  → persists readyAt + readyDispatch in SQLite
  → without GITHUB_TOKEN returns HTTP 502 (path still implemented; data kept)

conclude-gate.yml
  → GET lab /api/campaigns/:id (verify required manuals PASS + gate)
  → PATCH check-run → success (uses checkRunId from input or lab payload)
```

`GITHUB_TOKEN` on the lab needs `actions:write` (dispatch) and optionally `checks:write` if you also call `/conclude` with direct patch. In Actions, `github.token` with `checks:write` is enough for the conclude job.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Listen port |
| `PUBLIC_BASE_URL` | `http://127.0.0.1:$PORT` | Base URL embedded in `resultUrl` / summaries |
| `LAB_DB_PATH` | `./data/lab.sqlite` / `/data/lab.sqlite` | SQLite file |
| `LAB_INGEST_TOKEN` | `demo-ingest-token` | Token for ingest + API reads (`Bearer` / `X-API-Token` / `X-Lab-Token`) |
| `LAB_INGEST_TOKEN` | `demo-ingest-token` | Token for API reads + manual updates / Ready / conclude |
| `GITHUB_TOKEN` | *(optional)* | PAT for Ready → `workflow_dispatch` |
| `CONCLUDE_WORKFLOW` | `conclude-gate.yml` | Workflow file to dispatch |
| `READY_SECRET` | *(falls back to LAB_INGEST_TOKEN)* | HMAC secret for `ready_proof` |
| `DEMO_BUILD_KEY` | *(Actions variable)* | Optional CI `buildKey` override for Hardware Validation workflow only |
| `GITHUB_OWNER` / `GITHUB_REPO` / `CHECK_NAME` | `1k-off` / `chronos-hw-test-dashboard` / `hardware-validation-gate` | GitHub target |

## Demo flow

```text
CI (Hardware Validation)  — only way campaigns appear
  select  → create check hardware-validation-gate (in_progress)
  hardware → mock_supervise (repo catalog) → summary.md / report.json
           → POST /api/campaigns (ingest statuses for this run)
  report  → PATCH check conclusion=failure while required manuals pending
            (workflow step also exits non-zero)

QA dashboard
  mark required manuals PASS (status copy in SQLite)
  click Ready → dispatch Conclude Gate

Conclude Gate
  fetch campaign from lab → PATCH check conclusion=success
```

Fake Studio `buildKey` used by the demo workflow: `esp_node_s/1.5.0.demo`. Lab never invents campaigns — only CI ingest.

## GitHub Actions

| Workflow | Role |
| --- | --- |
| `.github/workflows/hardware-validation.yml` | Mocked select → hardware (catalog) → report + gate |
| `.github/workflows/conclude-gate.yml` | Ready / workflow_dispatch: verify lab → patch check success |

### Secrets / variables (for live Actions → lab ingest)

**Hosted GitHub Actions cannot reach `http://127.0.0.1:8787` on your PC.** If `LAB_BASE_URL` is unset or points at localhost, the hardware job still builds artifacts and fails the gate for pending manuals, but the dashboard stays empty until something POSTs ingest.

Lab auth is **API token only** (disable proxy SSO on the public URL). CI sends `Authorization: Bearer $LAB_INGEST_TOKEN` on ingest; conclude-gate sends `Authorization: Bearer $LAB_INGEST_TOKEN` on reads.

| Type | Name | Purpose |
| --- | --- | --- |
| Secret | `LAB_INGEST_TOKEN` | Bearer when CI posts to lab `POST /api/campaigns` (match lab env; local demo `demo-ingest-token`) |
| Secret | `LAB_INGEST_TOKEN` | Bearer for conclude-gate lab verify + QA mutations (match lab; local demo `demo-ingest-token`) |
| **Variable** (not Secret) | `LAB_BASE_URL` | **Publicly reachable** lab base URL, no trailing slash — `https://ctd.sandbox.ukad.dev` |
| Variable | `DEMO_BUILD_KEY` | Optional override |

#### Option A — public reverse proxy (live CI ingest)

1. Keep the lab running locally (`podman compose up` / `npm run dev` / `npm start` on port 8787) with `LAB_INGEST_TOKEN` set (default in `.env.example`).
2. Expose it at `https://ctd.sandbox.ukad.dev` (user reverse proxy). **Turn off SSO** on that host so Actions reaches the lab; the lab enforces tokens on `/api/*`.
3. Repo → Settings → Secrets and variables → Actions:
   - Variable `LAB_BASE_URL` = `https://ctd.sandbox.ukad.dev` (no trailing slash; workflows strip `/` if present)
   - Secret `LAB_INGEST_TOKEN` = same value as lab `LAB_INGEST_TOKEN` (demo: `demo-ingest-token`)
   - Secret `LAB_INGEST_TOKEN` = same value as lab `LAB_INGEST_TOKEN` (demo: `demo-ingest-token`)
4. Re-run **Hardware Validation**. The hardware job should log `Ingested into lab at …` and the dashboard lists the campaign with red/pending required manuals.

#### Option B — artifact pull (no public URL)

Workflow already uploads `hardware-validation-<run_id>` (includes `ingest-payload.json`). After any run:

```bash
# lab must be up on 8787
npm run pull:ingest -- --run-id <github_run_id>
# or: node scripts/pull-and-ingest.mjs --run-id 48521788296
```

That downloads the artifact via `gh` and `POST`s `/api/campaigns` to `http://127.0.0.1:8787`.

## Local smoke test

```bash
podman compose up --build -d
curl -s http://127.0.0.1:8787/health
# Incomplete POST /api/campaigns → 400 (lab does not invent results)
# Unauthenticated /api/* → 401 JSON
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8787/api/campaigns   # expect 401
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer wrong" http://127.0.0.1:8787/api/campaigns   # expect 401
npm ci
node scripts/mock_supervise.mjs \
  --config .github/hardware-validation/bench.yaml \
  --suite remote \
  --output build/validation-ci \
  --build-key esp_node_s/1.5.0.demo \
  --candidate 1.5.0.demo \
  --head-sha localsmoke \
  --check-run-id 0 \
  --workflow-run-url http://127.0.0.1:8787/ \
  --run-id local-smoke-1 \
  --manual-qa lab/manual-qa.json \
  --lab-base-url http://127.0.0.1:8787 \
  --lab-token demo-ingest-token
# manuals pending → gate=manuals_pending
CID=$(curl -s -H "Authorization: Bearer demo-ingest-token" http://127.0.0.1:8787/api/campaigns | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).campaigns[0].id))")
curl -s -X PATCH -H "Authorization: Bearer demo-ingest-token" -H "content-type: application/json" \
  -d '{"status":"PASS"}' "http://127.0.0.1:8787/api/campaigns/$CID/manual/visual-led"
curl -s -X PATCH -H "Authorization: Bearer demo-ingest-token" -H "content-type: application/json" \
  -d '{"status":"PASS"}' "http://127.0.0.1:8787/api/campaigns/$CID/manual/button-reset"
# Ready may 502 without GITHUB_TOKEN — SQLite still stores readyAt
curl -s -o /tmp/ready.json -w "%{http_code}" -X POST -H "Authorization: Bearer demo-ingest-token" \
  -H "content-type: application/json" -d '{}' "http://127.0.0.1:8787/api/campaigns/$CID/ready"
podman compose restart lab
curl -s -H "X-API-Token: demo-ingest-token" "http://127.0.0.1:8787/api/campaigns/$CID"   # same manuals + readyAt
```

## Firmware metadata (docs only)

See [`docs/firmware-metadata-contract.md`](docs/firmware-metadata-contract.md) and [`docs/samples/`](docs/samples/) for the proposed `validationResultUrl` annotation payload. No Portal/Studio changes in this demo.

## Layout

```text
.github/hardware-validation/  SPECTRE bench.yaml + runner.json
mock_validation/              Mock plan/policy (stub chronos_validation)
scripts/mock_supervise.mjs    Mock supervise CLI
lab/manual-qa.json            Demo manual QA catalog
src/                          Node HTTP service (API + dashboard UI + SQLite)
Dockerfile / compose.yaml     Podman & Docker Compose (+ lab-sqlite volume)
.github/workflows/            hardware-validation.yml, conclude-gate.yml
docs/                         metadata contract + samples
```

## Explicitly mocked

- No MQTT bench, no `chronos_validation` package, no firmware binaries
- Automatic results are always PASS in the mock generator
- Check / workflow_dispatch soft-fails without tokens; lab data still persists
