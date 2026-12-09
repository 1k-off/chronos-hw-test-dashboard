# chronos-hw-test-dashboard

Mocked Chronos firmware lab: GitHub Actions hardware-validation shape + Node HTTP QA dashboard (Docker/Podman).

- **No real hardware / MQTT / SPECTRE runner.**
- **Preferred:** `cp .env.example .env && podman compose up --build` → http://127.0.0.1:8787
- **Node:** `npm install && npm run build && npm start` (or `npm run dev`)
- Seed: open dashboard “Seed demo campaign” or `POST /api/seed`
- Env: `LAB_INGEST_TOKEN` / `LAB_QA_TOKEN` default to `demo-ingest-token` / `demo-qa-token` (see `.env.example`); optional `GITHUB_TOKEN`, `PORT` (8787), `PUBLIC_BASE_URL`. QA-protected routes require `Authorization: Bearer <LAB_QA_TOKEN>`.
- Metadata contract (docs only): `docs/firmware-metadata-contract.md`
- Cloudflare Workers / wrangler path was dropped; do not reintroduce wrangler for the demo stand.
