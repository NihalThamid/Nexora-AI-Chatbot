# Nexora AI Chatbot

> *"More Than a Chatbot. Your Website's AI Sales Agent."*

**Developer:** Nihal Thamid  
**Platform:** Hybrid WordPress Plugin + Google Cloud Run Backend + React Admin Dashboard  
**Primary AI Provider:** Google Gemini (`@google/genai` server-side)

Nexora AI Chatbot is a full-stack AI sales and support platform for WordPress and WooCommerce websites. It combines a SaaS administration dashboard, an embeddable Shadow DOM chatbot widget, a downloadable WordPress plugin (`/nexora-ai-chatbot/`), and a versioned `/api/v1/*` Express backend designed for Google Cloud Run.

## Key Features

- **Versioned REST API (`/api/v1/*`)**: Consistent `{ success, message, data, error }` response envelope, Zod validation, JWT access/refresh token rotation, HMAC-SHA256 WordPress authentication with replay protection, rate limiting, and Cloud Logging structured JSON logs.
- **Gemini AI Engine with Retry & Fallback**: Uses `@google/genai` Interactions API server-side with 10 allowlisted Action Registry tools and automatic fallback across `gemini-helium` → `gemini-3.5-flash-lite` → `gemini-4-hydrogen`.
- **WordPress & WooCommerce Plugin**: Included inside `/nexora-ai-chatbot/` and downloadable as a zip via `GET /api/plugin/download`, complete with `includes/class-nexora-cloud-client.php` for signed cloud communication.
- **Cloud Run & PostgreSQL Ready**: Multi-stage `Dockerfile`, `.dockerignore`, graceful `SIGTERM`/`SIGINT` shutdown, and PostgreSQL 15+ + `pgvector` schema migration in `database/migrations/001_init.sql`.
- **Admin Dashboard Preserved**: Full React 19 + Tailwind v4 dashboard covering assistants, conversations, knowledge base, commerce, leads/bookings, workflows, analytics, and Design Studio.

## Quick Start (Local)

```bash
npm install
cp .env.example .env
# Set GEMINI_API_KEY in .env (never commit real secrets)
npm run dev
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts Express + Vite dev server on port 3000 |
| `npm run build` | Builds frontend (`dist/`) and bundles backend (`dist/server.js`) |
| `npm start` | Runs production server (`node dist/server.js`) |
| `npm run lint` | Runs TypeScript check (`tsc --noEmit`) |
| `npm test` | Runs Vitest + Supertest API test suite |

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Hybrid system design and why `POST /` returns 405
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) — Full `/api/v1/*` reference and `curl` examples
- [GOOGLE_CLOUD_SETUP.md](./GOOGLE_CLOUD_SETUP.md) — GCP project, Secret Manager, Cloud SQL, and logging setup
- [CLOUD_RUN_DEPLOYMENT.md](./CLOUD_RUN_DEPLOYMENT.md) — Docker build and `gcloud run deploy` commands
- [WORDPRESS_INTEGRATION.md](./WORDPRESS_INTEGRATION.md) — Connecting WordPress with HMAC-SHA256 signing
- [SECURITY.md](./SECURITY.md) — Authentication, replay protection, URL checks, and secrets hygiene
- [ENVIRONMENT_VARIABLES.md](./ENVIRONMENT_VARIABLES.md) — Configuration variable reference
