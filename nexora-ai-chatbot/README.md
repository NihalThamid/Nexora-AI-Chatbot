# Nexora AI Chatbot

**Developer:** Nihal Thamid  
**Tagline:** *More Than a Chatbot. Your Website's AI Sales Agent.*

## WordPress Installation
1. Download `nexora-ai-chatbot.zip` from the Nexora Control Plane (or zip the `nexora-ai-chatbot/` folder).
2. In WordPress Admin go to **Plugins > Add New > Upload Plugin** and upload `nexora-ai-chatbot.zip`.
3. Click **Activate**. Activation creates all 12 custom `wp_nexora_*` tables via `dbDelta` and schedules daily WP-Cron synchronization.
4. Configure your server-side provider constant in `wp-config.php`:
   ```php
   define( 'NEXORA_GEMINI_API_KEY', 'your-server-side-key' );
   define( 'NEXORA_ENCRYPTION_KEY', 'random-64-char-secret' );
   ```
5. Embed anywhere using the Gutenberg block **Nexora AI Chatbot** or shortcode `[nexora_chatbot]`. The floating widget mounts inside an isolated Shadow DOM so Elementor, Divi, Astra, Kadence, Avada, and Gutenberg CSS cannot conflict.

## Security Safeguards
- Capability checks (`manage_options`) and WordPress REST nonces on all admin routes.
- Prepared SQL queries (`$wpdb->prepare`) and strict output escaping (`esc_html`, `esc_attr`, `esc_url`).
- AES-256-GCM encryption for stored credentials and HMAC-SHA256 webhook signatures.
- Allowlisted Action Registry blocking arbitrary PHP/SQL/shell execution.
- Identity verification (order number + billing email) required before returning private order data.
- SSRF URL validation on webhook and crawler endpoints (`wp_http_validate_url` / `wp_safe_remote_post`).

## Cloud Backend Schema
See `cloud/schema.sql` for the PostgreSQL 15+ and `pgvector` multi-tenant schema (`organizations`, `sites`, `site_installations`, `subscriptions`, `api_credentials`, `knowledge_sources`, `knowledge_chunks`, `vector_embeddings`, `cloud_conversations`, `cloud_actions`, `usage_records`, `audit_logs`).
