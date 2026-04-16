# Data lineage API (mock BFF)

## Prerequisites

- **Node.js 20+**

## Configuration

Environment variables are loaded with **dotenv** from **`backend/.env`** (optional). Copy **`.env.example`** → **`.env`** — that file is **gitignored**; do not commit secrets.

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | HTTP listen port for the BFF |
| `NODE_ENV` | `development` | Standard Node environment |
| `LINEAGE_PROVIDER` | `mock` | Lineage port implementation (`mock` or future `aristotle`) |

Placeholder keys for future integrations (e.g. Aristotle) belong in **`.env`** only, not in source control.

## Lineage data source (mock vs future Aristotle)

Lineage reads/writes go through **ports** (`src/lineage/registry.js`). The default **`LINEAGE_PROVIDER=mock`** uses the in-memory seed store. To integrate Aristotle later, implement a provider that returns the same internal record shapes; see **`src/lineage/README.md`**. Routes and response DTOs stay the same.

## Start the server

```bash
cd backend
npm install
cp .env.example .env   # optional; defaults to PORT=3000
npm run dev
```

For a one-shot run without watch:

```bash
npm start
```

## Base URL

If you change **`PORT`**, use that port in URLs and point the frontend **`VITE_PROXY_TARGET`** / **`VITE_API_BASE_URL`** at the same host/port.

- Default: **`http://localhost:3000`**
- API prefix: **`/api/v1`**
- Health (not versioned): **`GET /health`**

## Example requests

Replace host/port if you changed `PORT` in `.env`.

```bash
# Health
curl -s "http://localhost:3000/health"

# Lineage graph (dataset layer)
curl -s "http://localhost:3000/api/v1/lineage/graph?center=ds-commerce-order-enriched&direction=BOTH&degree=2&layer=DATASET"

# Lineage graph (distribution layer)
curl -s "http://localhost:3000/api/v1/lineage/graph?center=dist-commerce-order-enriched-snowflake&direction=DOWNSTREAM&degree=2&layer=DISTRIBUTION"

# Impact analysis (upstream or downstream only — not BOTH)
curl -s "http://localhost:3000/api/v1/lineage/impact?center=ds-commerce-order-enriched&direction=DOWNSTREAM&degree=2&mode=exact&page=1&pageSize=20"

# Column lineage
curl -s "http://localhost:3000/api/v1/lineage/column?dataset=ds-commerce-order-enriched&fieldPath=customer_id&direction=UPSTREAM&degree=2"

# Entity search
curl -s "http://localhost:3000/api/v1/entities/search?q=commerce&types=DATASET&limit=10"

# Entity by id
curl -s "http://localhost:3000/api/v1/entities/ds-commerce-orders"

# Manual edge (mock user header optional)
curl -s -X POST "http://localhost:3000/api/v1/lineage/edges" \
  -H "Content-Type: application/json" \
  -H "x-mock-user: analyst@example.com" \
  -d '{"operations":[{"op":"add","scope":"dataset","from":"ds-commerce-web-sessions","to":"ds-finance-revenue-daily","edgeKind":"MANUAL","rationale":"Documented cross-domain dependency for review."}]}'
```

Pretty-print JSON (if `jq` is installed):

```bash
curl -s "http://localhost:3000/api/v1/entities/ds-commerce-orders" | jq .
```
