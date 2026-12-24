# Architecture — Nexora AI Chatbot

## System Topology

Nexora uses a hybrid architecture with three cooperating layers:

1. **WordPress Plugin (`nexora-ai-chatbot/`)**  
   Native PHP 8.1+ plugin providing WooCommerce catalog integration, Shadow DOM embeddable widget, Gutenberg block, shortcode `[nexora_chatbot]`, and the signed cloud client (`includes/class-nexora-cloud-client.php`).
2. **Centralized Node.js / Express Backend (`server.ts`, `server/*.ts`)**  
   Single container image serving both the React SaaS dashboard (`dist/`), legacy dashboard API routes (`/api/*`), and the versioned cloud REST API (`/api/v1/*`).
3. **Google Cloud Platform (`inspiring-strategy-pwpgt`, `asia-south1`)**  
   Cloud Run hosts the stateless Express backend container; Secret Manager holds runtime keys (`GEMINI_API_KEY`, `NEXORA_JWT_SECRET`, `NEXORA_REFRESH_SECRET`); Cloud Logging ingests structured JSON logs from stdout/stderr; Cloud SQL for PostgreSQL + `pgvector` is prepared via `database/migrations/001_init.sql`.

## Why `POST /` Returned `Cannot POST /`

Previously, `server.ts` only registered `GET /api/health`, `/api/*`, and `GET *` (SPA static fallback). Express does not accept `POST /` by design.

**Resolution:**
- WordPress and external clients must send requests to the dedicated REST endpoints under `/api/v1/*` (such as `POST /api/v1/chat` and `POST /api/v1/wordpress/chat`).
- `server.ts` now returns an explicit `HTTP 405 Method Not Allowed` JSON envelope on `POST /` pointing callers to the proper API routes instead of Express's default HTML error page.

## Backend Modules

| File | Responsibility |
| --- | --- |
| `server.ts` | `createApp()` factory, middleware stack, route mounting, Vite dev / static prod serving, graceful shutdown |
| `server/middleware.ts` | Response envelope helpers, Cloud Logging JSON formatter, request ID tracing, security headers, CORS allowlist, error handler |
| `server/auth.ts` | `scrypt` password hashing, HS256 JWT access/refresh tokens, Bearer auth middleware, WordPress HMAC-SHA256 verification & replay protection |
| `server/store.ts` | Multi-tenant cloud user, WordPress site, audit log, and revoked refresh token store (`data/nexora-cloud.json` in preview, supports `NEXORA_DATA_DIR`) |
| `server/v1-routes.ts` | Full `/api/v1/*` REST API with Zod validation and rate limiting |
| `server/ai-engine.ts` | Modular AI adapter powered by `@google/genai` with retry/fallback chain and 10 allowlisted Action Registry tools |
| `server/db.ts` | Atomic JSON persistence for dashboard entities, chunking, and keyword RAG retrieval (supports `NEXORA_DATA_DIR`) |
| `server/routes.ts` | Preserved dashboard `/api/*` endpoints and WordPress plugin zip exporter (`/api/plugin/download`) |
| `database/migrations/001_init.sql` | PostgreSQL 15+ & `pgvector` schema for all 15 multi-tenant cloud entities |

## Storage Strategy

- **Development / AI Studio Preview:** Uses atomic temp-write-rename JSON files (`data/nexora-db.json` and `data/nexora-cloud.json`) so the app boots instantly with zero external DB setup.
- **Production Scale-Out (Manual Step):** Provision Cloud SQL for PostgreSQL, enable `pgvector`, run `database/migrations/001_init.sql`, and bind a connection pool repository layer using `DATABASE_URL` before running multi-instance horizontal autoscaling.
