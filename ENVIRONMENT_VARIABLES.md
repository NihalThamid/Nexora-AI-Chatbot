# Environment Variables Reference

In production on Google Cloud Run, store secrets in **Secret Manager** and inject them with `--set-secrets`. Never prefix server secrets with `VITE_`.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `3000` | HTTP port bound on `0.0.0.0` (Cloud Run sets this automatically) |
| `NODE_ENV` | Yes (prod) | `development` | Set to `production` on Cloud Run; enables HSTS and hides stack details |
| `APP_URL` | No | `""` | Public origin URL where the Nexora app is hosted (auto-added to CORS allowlist) |
| `ALLOWED_ORIGINS` | Prod required | `""` | Comma-separated allowed browser origins for `/api/v1/*` CORS |
| `NEXORA_DISABLE_LEGACY_API` | Prod required | `false` | Set to `true` on Cloud Run to block unauthenticated legacy `/api/*` routes |
| `GEMINI_API_KEY` | Yes (live AI) | `""` | Server-side Google Gemini API key (Secret Manager) |
| `NEXORA_WP_DEFAULT_MODEL` | No | `gemini-3.5-flash-lite` | Default fast Gemini model for WordPress `/api/v1/wordpress/chat` requests |
| `NEXORA_GEMINI_FALLBACK_MODELS` | No | `gemini-3.5-flash-lite,gemini-helium,gemini-4-hydrogen` | Ordered comma-separated fallback model list |
| `NEXORA_JWT_SECRET` | Prod required | Ephemeral random | 32+ byte hex secret signing HS256 access tokens (15m TTL) |
| `NEXORA_REFRESH_SECRET` | Prod required | Ephemeral random | 32+ byte hex secret signing HS256 refresh tokens (7d TTL) |
| `NEXORA_WEBHOOK_SECRET` | Prod recommended | Ephemeral random | HMAC secret for outbound CRM/n8n webhook payloads |
| `SQL_HOST` | Yes (PG) | `""` | Cloud SQL Unix socket (`/cloudsql/PROJECT:REGION:INSTANCE`) or host IP |
| `SQL_DB_NAME` | Yes (PG) | `""` | PostgreSQL database name (`cloud_sql_development_database`) |
| `SQL_USER` | Yes (PG) | `""` | PostgreSQL runtime user |
| `SQL_PASSWORD` | Yes (PG) | `""` | PostgreSQL runtime password (Secret Manager) |
| `OPENAI_API_KEY` | No | `""` | Optional BYOK OpenAI provider key |
| `ANTHROPIC_API_KEY` | No | `""` | Optional BYOK Anthropic provider key |
| `NEXORA_DATA_DIR` | No | `./data` | Isolated fallback directory used only when `SQL_*` env vars are unset (unit tests) |

> **Note:** This backend uses discrete `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, and `SQL_PASSWORD` parameters via `pg.Pool` — do **not** configure `DATABASE_URL`. Firebase Admin uses Application Default Credentials (no JSON key file required on Cloud Run in project `inspiring-strategy-pwpgt`).
