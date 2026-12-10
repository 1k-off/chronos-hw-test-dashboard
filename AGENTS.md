# chronos-hw-test-dashboard

Mocked Chronos firmware lab: GitHub Actions hardware-validation shape + Node HTTP QA dashboard (Docker/Podman) with SQLite persistence.

- **No real hardware / MQTT / SPECTRE runner.**
- **Preferred:** `cp .env.example .env && podman compose up --build` → http://127.0.0.1:8787
- **Node:** `npm install && npm run build && npm start` (or `npm run dev`); needs Node ≥22.5 for `node:sqlite`
- **SPECTRE layout:** `.github/hardware-validation/{bench.yaml,runner.json}` only. Mock runner: `scripts/mock_supervise.mjs` + `mock_validation/`. Manual QA catalog: `lab/manual-qa.json` (used by mock_supervise when building ingest). Do **not** invent a SPECTRE-side automatic test catalog YAML.
- **Clean flow:** CI / `mock_supervise` builds a full ingest payload → `POST /api/campaigns`. Lab SQLite stores **only** that copy. Incomplete ingest → **400** (no invent/seed fallbacks in the lab service).
- **Campaigns / versions:** appear only after ingest with `buildKey`, `headSha`, `githubRunId` + `gitRef` (branch), `workflowRunId` / `checkRunId`, and `autoTests` / `manualTests` / `firmware` / `phases`. Home `/` lists versions; `/versions/:id` is the QA detail. Feature vs `main`/`dev` are distinct rows via `gitRef`.
- **Actions → lab:** Hosted runners cannot hit `127.0.0.1`. Set Actions variable `LAB_BASE_URL=https://ctd.sandbox.ukad.dev` (no trailing slash) + secret `LAB_INGEST_TOKEN` matching the lab process. Proxy SSO must be off for CI; lab auth is API token only. Manual `pull:ingest` is **disabled** (script kept; `ALLOW_PULL_INGEST=1` only).
- **API auth:** Every `/api/*` needs `LAB_INGEST_TOKEN` via `Authorization: Bearer …`, `X-API-Token`, `X-Lab-Token`, **or** signed-in `lab_auth` cookie. UI: unauthenticated users get `/login`; after sign-in the dashboard has no token field (cookie session). CI keeps using Bearer. `/health` stays open.
- **Persistence:** SQLite at `LAB_DB_PATH` (compose volume `lab-sqlite` → `/data/lab.sqlite`); statuses survive restart
- Ready: QA marks manuals PASS → **Ready** → re-run **failed jobs on the same** Hardware Validation run (`POST …/actions/runs/{githubRunId}/rerun-failed-jobs`) via **GitHub App** (setup at `/setup/github-app`) or `GITHUB_TOKEN`. The report job re-queries the lab before concluding. Do not use a separate Conclude Gate for the happy path.
- Env: `LAB_INGEST_TOKEN` defaults to `demo-ingest-token`; optional GitHub App / `GITHUB_TOKEN`, `READY_SECRET`, `PORT` (8787), `PUBLIC_BASE_URL`
- Metadata contract (docs only): `docs/firmware-metadata-contract.md`
- Cloudflare Workers / wrangler path was dropped; do not reintroduce wrangler for the demo stand.
