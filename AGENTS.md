# chronos-hw-test-dashboard

Mocked Chronos firmware lab: GitHub Actions hardware-validation shape + Cloudflare Worker QA dashboard.

- **No real hardware / MQTT / SPECTRE runner.**
- Local: `npm install && cp .dev.vars.example .dev.vars && npm run dev` → http://127.0.0.1:8787
- Seed: open dashboard “Seed demo campaign” or `POST /api/seed`
- Metadata contract (docs only): `docs/firmware-metadata-contract.md`
- Do not push until write access to `1k-off/chronos-hw-test-dashboard` is confirmed.
