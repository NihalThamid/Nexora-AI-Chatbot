# Cloud Run Deployment Guide

Target Project: **`inspiring-strategy-pwpgt`**  
Target Region: **`asia-south1`**  
Cloud SQL Instance: **`inspiring-strategy-pwpgt:asia-south1:ai-studio-200f74e9`** (`PostgreSQL 18.7`, `pgvector 0.8.7`)  
Database Name: **`cloud_sql_development_database`**  
Target Service: **`nexora-ai-backend`** (new dedicated service — does **not** overwrite existing `nexora-ai-chatbot`)  
Runtime: **Node.js 22 (`node:22-alpine`)**, `PORT=3000`, bound on `0.0.0.0:3000`, non-root user `node`

> **Approval Gate:** No deployment is executed automatically from this workspace. Review the secrets, IAM bindings, and `ALLOWED_ORIGINS` below, then run the command when ready.

## 1. Required Secret Manager Secrets

Create these secrets in project `inspiring-strategy-pwpgt` (never commit values):
- `GEMINI_API_KEY`
- `NEXORA_JWT_SECRET` (`openssl rand -hex 32`)
- `NEXORA_REFRESH_SECRET` (`openssl rand -hex 32`)
- `NEXORA_WEBHOOK_SECRET` (`openssl rand -hex 32`)
- `SQL_PASSWORD` (password for your PostgreSQL runtime user — **do not** store a `DATABASE_URL` string)

## 2. Minimum Runtime Service Account IAM Roles

Grant the Cloud Run runtime service account only:
- `roles/cloudsql.client` (for Unix socket connection to `ai-studio-200f74e9`)
- `roles/secretmanager.secretAccessor` (scoped per secret listed above)
- Note: `firebase-admin` initializes with Application Default Credentials (`projectId: "inspiring-strategy-pwpgt"` from `firebase-applet-config.json`), so **no private service-account JSON key file** is required when running on Cloud Run in project `inspiring-strategy-pwpgt`.

## 3. Exact `gcloud run deploy` Command

Replace `YOUR_EXISTING_POSTGRES_USER` and `https://nihalthamid.github.io` before executing:

```bash
gcloud run deploy nexora-ai-backend \
  --source . \
  --project inspiring-strategy-pwpgt \
  --region asia-south1 \
  --platform managed \
  --allow-unauthenticated \
  --port 3000 \
  --memory 1Gi \
  --cpu 1 \
  --concurrency 80 \
  --timeout 60 \
  --min-instances 0 \
  --max-instances 5 \
  --add-cloudsql-instances="inspiring-strategy-pwpgt:asia-south1:ai-studio-200f74e9" \
  --set-env-vars="NODE_ENV=production,NEXORA_API_ONLY=true,NEXORA_DISABLE_LEGACY_API=true,NEXORA_WP_DEFAULT_MODEL=gemini-3.5-flash-lite,NEXORA_GEMINI_FALLBACK_MODELS=gemini-3.5-flash-lite,gemini-helium,gemini-4-hydrogen,SQL_HOST=/cloudsql/inspiring-strategy-pwpgt:asia-south1:ai-studio-200f74e9,SQL_DB_NAME=cloud_sql_development_database,SQL_USER=YOUR_RUNTIME_SQL_USER,ALLOWED_ORIGINS=https://your-wordpress-site.com" \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest,NEXORA_JWT_SECRET=NEXORA_JWT_SECRET:latest,NEXORA_REFRESH_SECRET=NEXORA_REFRESH_SECRET:latest,NEXORA_WEBHOOK_SECRET=NEXORA_WEBHOOK_SECRET:latest,SQL_PASSWORD=SQL_PASSWORD:latest"
```

> **Note on `ALLOWED_ORIGINS` / `--set-env-vars` escaping:** Because `NEXORA_GEMINI_FALLBACK_MODELS` contains commas, use Cloud Run's delimiter syntax `^@^` if passing multiple comma-separated values:
> ```bash
> --set-env-vars="^@^NODE_ENV=production@NEXORA_API_ONLY=true@NEXORA_DISABLE_LEGACY_API=true@NEXORA_WP_DEFAULT_MODEL=gemini-3.5-flash-lite@NEXORA_GEMINI_FALLBACK_MODELS=gemini-3.5-flash-lite,gemini-helium,gemini-4-hydrogen@SQL_HOST=/cloudsql/inspiring-strategy-pwpgt:asia-south1:ai-studio-200f74e9@SQL_DB_NAME=cloud_sql_development_database@SQL_USER=YOUR_RUNTIME_SQL_USER@ALLOWED_ORIGINS=https://your-wordpress-site.com"
> ```

## 4. Impact on Existing Resources

- Deploying **`nexora-ai-backend`** creates a brand-new Cloud Run service and **does not** modify or overwrite `nexora-ai-chatbot`.
- Attaching `ai-studio-200f74e9` reuses the existing Cloud SQL PostgreSQL 18.7 instance and preserves all migrated rows and `pgvector` embeddings.

## 5. Post-Deployment Smoke Checks

```bash
SERVICE_URL="https://YOUR-SERVICE-URL"
curl -s "${SERVICE_URL}/api/v1/health"
curl -s "${SERVICE_URL}/api/v1/status"
curl -s "${SERVICE_URL}/api/v1/version"
# Verify legacy unauthenticated routes are disabled (expect HTTP 403 LEGACY_API_DISABLED)
curl -i -s "${SERVICE_URL}/api/leads"
# Verify POST / returns clean 405 JSON envelope
curl -i -s -X POST "${SERVICE_URL}/"
```
