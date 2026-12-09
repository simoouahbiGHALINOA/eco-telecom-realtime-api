# ECO Telecom Realtime API

A strict TypeScript HTTP service for bounded cellular network telemetry observations. The API validates metric-specific ranges, retains only the newest 1,000 observations in memory, and paginates with opaque, expiring cursors.

## Run locally

```powershell
npm ci
npm run build
npm start
```

The service listens on `127.0.0.1:4173` by default. Set `PORT` to change the port.

## Endpoints

- `GET /health` — service status and published bounds.
- `POST /observations` — append one observation; JSON request bodies are limited to 16 KiB.
- `GET /observations?limit=50&cursor=...` — read an oldest-first page. `limit` is an integer from 1 to 100. Follow the returned `nextCursor`; a cursor older than the retained window returns `410 Gone`.

Example:

```powershell
curl.exe -H "Content-Type: application/json" -d "{\"network\":\"5G-west\",\"cellId\":\"cell-17\",\"observedAt\":\"2026-12-08T12:00:00Z\",\"metric\":\"latency_ms\",\"value\":18.5}" http://127.0.0.1:4173/observations
curl.exe "http://127.0.0.1:4173/observations?limit=25"
```

Supported metrics and inclusive bounds: `latency_ms` (0–600,000), `download_mbps` and `upload_mbps` (0–100,000), and `packet_loss_pct` (0–100). Observations are intentionally ephemeral: restart clears the in-memory ring buffer.

## Quality checks

```powershell
npm run lint
npm run check
npm test
npm run build
```

See [architecture](docs/architecture.md) and the [project site](https://simoouahbighalinoa.github.io/eco-telecom-realtime-api/).
