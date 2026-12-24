# API Documentation (`/api/v1`)

All `/api/v1/*` endpoints return a consistent JSON envelope:

```json
{
  "success": true,
  "message": "Human-readable summary.",
  "data": {},
  "error": null
}
```

On errors:

```json
{
  "success": false,
  "message": "Description of what went wrong.",
  "data": null,
  "error": {
    "code": "ERROR_CODE"
  }
}
```

## Authentication Modes

1. **Bearer JWT (`Authorization: Bearer <accessToken>`)**: Used by dashboard/SaaS API clients. Access tokens expire in 15 minutes; refresh tokens rotate on every `POST /api/v1/auth/refresh` call.
2. **WordPress HMAC-SHA256 Headers**: Used by WordPress sites calling `/api/v1/wordpress/*` (except `/connect`, which uses Bearer JWT).
   - `X-Nexora-Site-Id`: `nx_site_...`
   - `X-Nexora-Timestamp`: Unix epoch seconds (must be within ±300s)
   - `X-Nexora-Nonce`: Unique per-request string (replay blocked with HTTP 409)
   - `X-Nexora-Signature`: `sha256=` + `HMAC_SHA256(key = hex(sha256(siteSecret)), msg = "<timestamp>.<nonce>.<rawBody>")`

## Endpoints Reference

### System
- `GET /api/v1/health` — Public liveness probe
- `GET /api/v1/status` — Environment, storage mode, provider booleans, counts, memory
- `GET /api/v1/version` — API/backend version and compatibility metadata

### Authentication
- `POST /api/v1/auth/register` — `{ name, email, password, orgName? }` → `201` token pair
- `POST /api/v1/auth/login` — `{ email, password }` → `200` token pair
- `POST /api/v1/auth/verify` — Verifies Bearer token (or `{ token }`)
- `POST /api/v1/auth/refresh` — `{ refreshToken }` → rotates refresh token & issues new pair

### AI Chatbot *(Bearer JWT required)*
- `POST /api/v1/chat` — `{ message, conversationId?, botId?, sessionId?, visitorPage?, confirmAction? }`
- `POST /api/v1/chat/stream` — Same payload, returns SSE (`event: delta`, `event: tool`, `event: done`, `event: error`)
- `GET /api/v1/conversations` — Optional `?limit=&botId=&status=`
- `GET /api/v1/conversations/:id` — Single conversation transcript
- `POST /api/v1/conversations` — Create conversation (`201`)
- `DELETE /api/v1/conversations/:id` — Delete conversation

### Knowledge Base *(Bearer JWT required)*
- `POST /api/v1/knowledge/sources` — Index text/FAQ/URL (private/metadata URLs rejected with `400`)
- `GET /api/v1/knowledge/sources` — List indexed sources and chunk counts
- `DELETE /api/v1/knowledge/sources/:id` — Remove source and chunks
- `POST /api/v1/knowledge/sync` — Re-chunk `{ sourceId? }` or entire knowledge base

### WordPress Integration
- `POST /api/v1/wordpress/connect` *(Bearer JWT)* — Registers site, returns `siteKey` & `siteSecret` once (`201`)
- `POST /api/v1/wordpress/verify` *(HMAC)* — Verifies site credentials and updates `lastVerifiedAt`
- `POST /api/v1/wordpress/chat` *(HMAC)* — Runs AI turn with per-site rate limit and usage tracking
- `POST /api/v1/wordpress/usage` *(HMAC)* — Reports token/latency usage
- `GET /api/v1/wordpress/config` *(HMAC)* — Returns active assistant and widget config (no secrets)

### Analytics *(Bearer JWT required)*
- `GET /api/v1/analytics/overview` — KPI totals across conversations, leads, KB, sites, and tokens
- `GET /api/v1/analytics/conversations` — Breakdown by status, sentiment, intent, and day
- `GET /api/v1/analytics/usage` — Breakdown by model, operation, site, and recent logs

## Example `curl` Commands

```bash
# Health check
curl -s http://localhost:3000/api/v1/health

# Register an owner account
curl -s -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Nihal Thamid","email":"owner@example.com","password":"ChangeMeStrong123!","orgName":"Nexora"}'

# Login and capture accessToken
curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"owner@example.com","password":"ChangeMeStrong123!"}'

# Send a chat message (replace <TOKEN>)
curl -s -X POST http://localhost:3000/api/v1/chat \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"message":"Compare DevBook Air 14 and StudioBook Pro 16"}'

# Connect a WordPress site
curl -s -X POST http://localhost:3000/api/v1/wordpress/connect \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"siteUrl":"https://shop.example.com","siteName":"My Store","woocommerceActive":true}'
```
