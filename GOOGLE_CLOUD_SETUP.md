# Google Cloud Setup Guide

Target Project: **`inspiring-strategy-pwpgt`**  
Target Region: **`asia-south1`**  
Provisioned Cloud SQL Instance: **`ai-studio-200f74e9`** (PostgreSQL + `pgvector 0.8.7`)

## 1. Enable Required APIs

```bash
gcloud config set project inspiring-strategy-pwpgt
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  sqladmin.googleapis.com \
  logging.googleapis.com \
  monitoring.googleapis.com
```

## 2. Cloud SQL Connection Configuration

The runtime backend connects to PostgreSQL using discrete `SQL_*` parameters via `pg.Pool` (no `DATABASE_URL` string):
- `SQL_HOST` — Cloud SQL Unix socket path on Cloud Run: `/cloudsql/inspiring-strategy-pwpgt:asia-south1:ai-studio-200f74e9`
- `SQL_USER` — PostgreSQL runtime username
- `SQL_PASSWORD` — PostgreSQL runtime password
- `SQL_DB_NAME` — PostgreSQL database name

Schema management is handled by Drizzle ORM (`src/db/schema.ts` + `src/db/drizzle.config.ts`) with `pgvector` HNSW cosine similarity indexing (`vector(768)` via `gemini-embedding-2`).

## 3. Create Secrets in Secret Manager

```bash
printf "%s" "YOUR_GEMINI_API_KEY" | gcloud secrets create GEMINI_API_KEY --data-file=-
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create NEXORA_JWT_SECRET --data-file=-
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create NEXORA_REFRESH_SECRET --data-file=-
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create NEXORA_WEBHOOK_SECRET --data-file=-
printf "%s" "YOUR_SQL_USER" | gcloud secrets create SQL_USER --data-file=-
printf "%s" "YOUR_SQL_PASSWORD" | gcloud secrets create SQL_PASSWORD --data-file=-
printf "%s" "YOUR_SQL_DB_NAME" | gcloud secrets create SQL_DB_NAME --data-file=-
```

Grant the Cloud Run runtime service account access to Secret Manager and Cloud SQL:

```bash
PROJECT_NUMBER=$(gcloud projects describe inspiring-strategy-pwpgt --format='value(projectNumber)')
SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

for SECRET in GEMINI_API_KEY NEXORA_JWT_SECRET NEXORA_REFRESH_SECRET NEXORA_WEBHOOK_SECRET SQL_USER SQL_PASSWORD SQL_DB_NAME; do
  gcloud secrets add-iam-policy-binding "$SECRET" \
    --member="serviceAccount:${SA}" \
    --role="roles/secretmanager.secretAccessor"
done

gcloud projects add-iam-policy-binding inspiring-strategy-pwpgt \
  --member="serviceAccount:${SA}" \
  --role="roles/cloudsql.client"
```

## 4. Firebase Authentication

Firebase Auth is configured for project **`inspiring-strategy-pwpgt`** (`/firebase-applet-config.json`). The backend verifies Firebase ID tokens via `firebase-admin` and syncs authenticated users atomically into the PostgreSQL `users` table (`firebase_uid`).

## 5. Cloud Logging & Monitoring

- Every `/api/*` request emits structured JSON logs containing `severity`, `timestamp`, `service`, `requestId`, `method`, `path`, `status`, and `durationMs`.
- Configure an uptime check targeting `GET /api/v1/health` every 60 seconds.
- Configure a log-based alert for `jsonPayload.severity="ERROR"`.
