# Security Architecture & Hardening

## Controls Implemented in Code

1. **Server-Side AI Keys Only**  
   `GEMINI_API_KEY` and optional BYOK keys are read exclusively on the Node.js backend via `process.env`. They are never returned by API endpoints, bundled into Vite assets, or entered in UI forms.
2. **Password Hashing & Token Security**  
   Passwords are hashed with `scrypt` + per-user 16-byte random salts and verified using `crypto.timingSafeEqual`. Access tokens expire in 15 minutes (`HS256`), and refresh tokens (7 days) rotate on every refresh call with revoked `jti` tracking to block reuse.
3. **WordPress HMAC-SHA256 Authentication & Replay Protection**  
   Each WordPress site receives unique `siteKey` and `siteSecret` credentials. Only `sha256(siteSecret)` is stored on the server. Incoming requests must include a fresh timestamp (±300s), unique nonce (replays rejected with HTTP `409`), and a valid HMAC-SHA256 signature checked in constant time.
4. **Input Validation & Error Hygiene**  
   All `/api/v1/*` request payloads are validated with Zod schemas. Malformed JSON returns `400 INVALID_JSON`, oversized bodies (>2 MB) return `413 PAYLOAD_TOO_LARGE`, and production error responses omit stack traces and internal messages.
5. **External URL Protection**  
   Knowledge source URLs, WordPress site URLs, and webhook targets are validated by `validateExternalUrl()` (`server/security.ts`), which allows only `http://`/`https://` and blocks loopback, private RFC1918, IPv6 local, and cloud metadata (`169.254.169.254`, `metadata.google.internal`) addresses.
6. **CSV Formula Neutralization & Path Confinement**  
   Exports neutralize leading formula characters (`=`, `+`, `-`, `@`), and dynamic file paths resolve strictly within allowed directories.
7. **HTTP Security Headers & CORS Allowlist**  
   Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-XSS-Protection: 0`, and `Strict-Transport-Security` (in production). Unlisted browser origins on preflight `OPTIONS /api/v1/*` requests receive HTTP `403`.
8. **Rate Limiting & Audit Logging**  
   Per-IP auth limits, per-user chat limits, per-site WordPress limits, and per-tool Action Registry limits are enforced. Security-relevant actions (`auth.register`, `auth.login`, `wordpress.connect`, deletes) are recorded in audit logs.
9. **Non-Root Container**  
   The `Dockerfile` runs the production server as the unprivileged `node` user.

## Operational Hardening Checklist (Before Production Traffic)

- Set strong unique values for `NEXORA_JWT_SECRET`, `NEXORA_REFRESH_SECRET`, and `NEXORA_WEBHOOK_SECRET` in Google Secret Manager (do not rely on ephemeral random boot secrets across restarts).
- Restrict `ALLOWED_ORIGINS` to your exact production dashboard and WordPress domains.
- Move nonce replay tracking and rate-limit buckets to Redis/Memorystore or PostgreSQL when scaling beyond a single Cloud Run instance.
- Enforce HTTPS end-to-end and rotate WordPress site secrets periodically.
- Never commit `.env` files, JSON data stores, or secret keys to version control.
