# Firmware metadata contract (lab → Studio / Portal)

Demo-only documentation. **No Portal or Studio code changes** in this repo.

Related maps (Project store): Studio annotation overlay keyed by `buildKey`; SPECTRE Actions summary shape.

## Join key

Canonical Portal/Studio identity:

```text
{type}_{deviceType}[_{model}[_{hwProfile}]]/{version}
```

Demo example:

```text
esp_node_s/1.5.0.demo
```

`buildKey` contains `/` — Portal APIs take it as a **query param or body field**, never a path segment. This lab encodes it in URLs with `encodeURIComponent`.

## Recommended clean field (future Portal)

Add on `FirmwareBuildAnnotation` (and `FirmwareBuildView`):

| Field | Type | Notes |
| --- | --- | --- |
| `validationResultUrl` | string (HTTPS) | Stable lab result page for this `buildKey` |
| `validationStatus` | `PASS` \| `FAIL` \| `pending` | Pipeline/lab owned — not Studio `healthStatus` |
| `validationRunId` | string | Actions run id or lab campaign id |
| `validatedAt` | ISO-8601 | Set when overall PASS |

Suggested API (Portal, later):

```http
PUT /api/firmware/annotations/validation-result
Content-Type: application/json

{
  "buildKey": "esp_node_s/1.5.0.demo",
  "validationResultUrl": "https://lab.example/results/esp_node_s%2F1.5.0.demo",
  "validationStatus": "PASS",
  "validationRunId": "48111801563",
  "validatedAt": "2026-03-09T12:00:00Z"
}
```

Studio UI later: one outbound “Hardware validation” link on `FirmwareDetail` next to health / release notes.

## Zero-schema v0 (works today, ugly)

Until Portal grows a dedicated field:

- Put the result URL in upload `Description` / `releaseNotes` text, or
- Post a comment via `POST /firmware/annotations/comments`

URLs are plain text in Studio today (not auto-linkified).

## What this lab publishes

Each campaign exposes:

| Artifact | Path |
| --- | --- |
| Human result page | `{LAB_PUBLIC_BASE_URL}/results/{urlEncodedBuildKey}` |
| JSON metadata | same URL `?format=json` or `/api/campaigns/{id}/annotation` |
| SPECTRE-like summary | `/api/campaigns/{id}/summary.md` |
| report.json (schema 2-ish) | `/api/campaigns/{id}/report.json` |

Sample annotation payload: [`samples/annotation-validation-result.json`](./samples/annotation-validation-result.json).

## Do not overload

- `healthStatus` (Recommended / Stable / …) — staff rollout signal, not campaign PASS/FAIL
- `releaseNotesSource` — already `"upload"` \| `"manual"`
- Embedding full Actions markdown into Studio — deep-link out instead
