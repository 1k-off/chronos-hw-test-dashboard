# chronos-hw-test-dashboard

**Mocked** Chronos firmware hardware-validation lab + QA dashboard.

Mirrors the SPECTRE `hardware-validation` shape (select → hardware → report, `hardware-validation-gate` check, SPECTRE-like `summary.md`) with **no real devices**. Required manual tests live in a small Node HTTP lab service; unfinished manuals keep the gate at **failure** until QA marks them PASS and a conclude path runs.

Intended GitHub remote: [`1k-off/chronos-hw-test-dashboard`](https://github.com/1k-off/chronos-hw-test-dashboard) (private preferred).

> **Note:** The Cloudflare Workers / wrangler path was dropped. Run with **Podman/Docker** (preferred) or plain Node.

## Quick start (Podman / Docker)

```bash
cp .env.example .env
podman compose up --build
# or: docker compose up --build
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787) → **Seed demo campaign**. The QA token field is prefilled with `demo-qa-token` for local demos.

## Quick start (Node, no container)

```bash
npm install
cp .env.example .env   # recommended; server also defaults demo tokens if unset
npm run build && npm start
# or iterative: npm run dev
```

| Action | How |
| --- | --- |
| List campaigns | `GET /api/campaigns` |
| Ingest CI results | `POST /api/campaigns` + `Authorization: Bearer $LAB_INGEST_TOKEN` |
| Update manual test | `PATCH /api/campaigns/:id/manual/:testId` `{ "status": "PASS" }` + `Authorization: Bearer $LAB_QA_TOKEN` |
| Result page (Studio-ready URL) | `/results/esp_node_s%2F1.5.0.demo` |
| Annotation JSON | `/api/campaigns/:id/annotation` |
| Conclude Checks API | `POST /api/campaigns/:id/conclude` (needs `GITHUB_TOKEN` + `checkRunId`) |

Generate a local summary artifact without the lab service:

```bash
npm run mock:summary
# → build/validation-ci/{summary.md,report.json,annotation.json}
```

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Listen port |
| `PUBLIC_BASE_URL` | `http://127.0.0.1:$PORT` | Base URL embedded in `resultUrl` / summaries (`LAB_PUBLIC_BASE_URL` also accepted) |
| `LAB_INGEST_TOKEN` | `demo-ingest-token` | Bearer for `POST /api/campaigns` (compose / `.env.example` / server default) |
| `LAB_QA_TOKEN` | `demo-qa-token` | Bearer for manual updates / conclude (same defaults; required on those routes when set) |
| `GITHUB_TOKEN` | *(optional)* | PAT with `checks:write` for conclude-from-service |
| `DEMO_BUILD_KEY` | `esp_node_s/1.5.0.demo` | Seed build key |
| `GITHUB_OWNER` / `GITHUB_REPO` / `CHECK_NAME` | `1k-off` / `chronos-hw-test-dashboard` / `hardware-validation-gate` | Checks API target |

## Demo flow

```text
CI (Hardware Validation)
  select  → create check hardware-validation-gate (in_progress)
  hardware → mock auto tests, write summary.md + artifact, POST lab ingest
  report  → PATCH check conclusion=failure while required manuals pending
            (workflow step also exits non-zero)

QA dashboard
  mark required manuals PASS

Conclude
  workflow_dispatch Conclude Gate  — or —  POST /api/campaigns/:id/conclude
  → PATCH check conclusion=success
```

Fake Studio `buildKey`: `esp_node_s/1.5.0.demo`.

## GitHub Actions

| Workflow | Role |
| --- | --- |
| `.github/workflows/hardware-validation.yml` | Mocked select → hardware → report + gate |
| `.github/workflows/conclude-gate.yml` | Manual conclude after manuals PASS |

### Secrets / variables (after a public lab URL exists)

| Type | Name | Purpose |
| --- | --- | --- |
| Secret | `LAB_INGEST_TOKEN` | Bearer when CI posts to lab `POST /api/campaigns` |
| Secret | `LAB_QA_TOKEN` | Optional lab verify from conclude-gate |
| Variable | `LAB_BASE_URL` | Public lab base URL (no trailing slash) |
| Variable | `DEMO_BUILD_KEY` | Optional override |

`github.token` in Actions is enough for creating/patching check-runs **in this repo** once workflows run with `checks: write`.

## Firmware metadata (docs only)

See [`docs/firmware-metadata-contract.md`](docs/firmware-metadata-contract.md) and [`docs/samples/`](docs/samples/) for the proposed `validationResultUrl` annotation payload. No Portal/Studio changes in this demo.

## Layout

```text
src/                     Node HTTP service (API + dashboard UI)
Dockerfile / compose.yaml  Podman & Docker Compose
scripts/generate-mock-campaign.mjs
.github/workflows/       hardware-validation.yml, conclude-gate.yml
docs/                    metadata contract + samples
fixtures/bench.yaml      mock bench description
```

## Explicitly mocked

- No MQTT bench, no `chronos_validation` package, no firmware binaries
- In-memory campaign store (resets when the process/container restarts)
- Check creation soft-warns if the Checks API is unavailable
