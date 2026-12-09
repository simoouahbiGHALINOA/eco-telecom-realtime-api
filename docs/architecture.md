# Architecture

The service is a dependency-light Node.js HTTP application written in strict TypeScript.

## Data flow

`src/server.ts` parses the HTTP route and bounded JSON body, then delegates validation and retention to `src/domain.ts`. `ObservationStore` assigns monotonic identifiers, normalizes timestamps, and keeps a fixed-size 1,000-entry ring window. The store is in-memory by design; no customer telemetry is written to disk.

Pagination uses base64url-encoded versioned sequence cursors. The API returns at most 100 records per request. Cursors from records that have fallen out of the retention window receive `410 Gone`, preventing clients from silently skipping data.

## Boundaries

- Request body: 16 KiB maximum.
- Retained observations: 1,000 maximum.
- Page size: 1–100 records (default 50).
- Metrics: finite numbers validated against metric-specific inclusive ranges.

`test/server.test.mjs` verifies domain limits, cursor behavior, and HTTP responses. The CI workflow runs ESLint, TypeScript checks, tests, and a production build. The Pages workflow publishes the static documentation under `docs/`.
