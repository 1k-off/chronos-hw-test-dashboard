# chronos-hw-test-dashboard

Mocked Chronos firmware lab: GitHub Actions hardware-validation shape + Node HTTP QA dashboard (Docker/Podman) with SQLite persistence.

- **No real hardware / MQTT / SPECTRE runner.**
- **Preferred:** `cp .env.example .env && podman compose up --build` → http://127.0.0.1:8787
- **Node:** `npm install && npm run build && npm start` (or `npm run dev`); needs Node ≥22.5 for `node:sqlite`
- **SPECTRE layout:** `.github/hardware-validation/{bench.yaml,runner.json}` only. Mock runner: `scripts/mock_supervise.mjs` + `mock_validation/`. Manual QA: `lab/manual-qa.json` (demo app). Do **not** invent a SPECTRE-side automatic test catalog YAML.
- **Source of truth:** repo catalog (bench/runner + mock supervise plan + `lab/manual-qa.json`). SQLite stores **only** a copy of test statuses for a specific pipeline campaign — never invent campaigns from a Seed button/API.
- **Campaigns:** appear only when CI / `mock_supervise` POSTs `POST /api/campaigns` (ingest) with results tied to a run (`buildKey`, `headSha`, `workflowRunId` / `checkRunId`, statuses from report). There is **no** `/api/seed`.
- **Actions → lab:** Hosted runners cannot hit `127.0.0.1`. Set Actions variable `LAB_BASE_URL=https://ctd.sandbox.ukad.dev` (no trailing slash) + secrets `LAB_INGEST_TOKEN` / `LAB_QA_TOKEN` matching the lab process, **or** after a run: `npm run pull:ingest -- --run-id <id>` (downloads artifact + POSTs ingest locally). Proxy SSO must be off for CI; lab auth is API token only.
- **API auth:** Every `/api/*` route returns **401 JSON** without a token. Accept `Authorization: Bearer …`, `X-API-Token`, or `X-Lab-Token`. Reads accept ingest **or** QA token; `POST /api/campaigns` needs `LAB_INGEST_TOKEN`; manual / Ready / conclude need `LAB_QA_TOKEN`. HTML `/` and `/results/*` stay open; `/health` stays open.
- **Persistence:** SQLite at `LAB_DB_PATH` (compose volume `lab-sqlite` → `/data/lab.sqlite`); statuses survive restart
- Ready: QA marks manuals PASS → **Ready** → `workflow_dispatch` `conclude-gate.yml` (may 502 without `GITHUB_TOKEN`)
- Env: `LAB_INGEST_TOKEN` / `LAB_QA_TOKEN` default to `demo-ingest-token` / `demo-qa-token`; optional `GITHUB_TOKEN`, `READY_SECRET`, `PORT` (8787), `PUBLIC_BASE_URL`
- Metadata contract (docs only): `docs/firmware-metadata-contract.md`
- Cloudflare Workers / wrangler path was dropped; do not reintroduce wrangler for the demo stand.
