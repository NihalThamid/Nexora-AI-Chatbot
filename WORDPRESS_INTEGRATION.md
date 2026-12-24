# WordPress Integration Guide

The installable WordPress plugin lives in `/nexora-ai-chatbot/` and can be downloaded as a zip archive from `GET /api/plugin/download`.

## Architecture

The WordPress plugin includes `includes/class-nexora-cloud-client.php`, which communicates with the Cloud Run backend over HTTPS using WordPress's native HTTP API (`wp_remote_post` and `wp_remote_get`).

## Step 1: Register Your WordPress Site on the Cloud Backend

Authenticate as an owner/admin via `POST /api/v1/auth/login`, then call:

```bash
curl -s -X POST "https://YOUR_CLOUD_RUN_URL/api/v1/wordpress/connect" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -d '{
    "siteUrl": "https://your-wordpress-site.com",
    "siteName": "My WooCommerce Store",
    "wpVersion": "6.7",
    "pluginVersion": "1.0.0",
    "woocommerceActive": true
  }'
```

The backend returns `siteKey` (`nx_site_...`) and `siteSecret` (`nx_sec_...`) **once**. Only the SHA-256 hash of `siteSecret` is stored on the server.

## Step 2: Store Credentials in `wp-config.php`

For strongest security, define the credentials as PHP constants outside the WordPress database:

```php
define( 'NEXORA_CLOUD_URL',   'https://YOUR_CLOUD_RUN_URL' );
define( 'NEXORA_SITE_KEY',    'nx_site_your_site_key' );
define( 'NEXORA_SITE_SECRET', 'nx_sec_your_site_secret' );
```

## Step 3: Request Signing Specification

Every request from WordPress to `/api/v1/wordpress/{verify,chat,usage,config}` sends four headers:

| Header | Value |
| --- | --- |
| `X-Nexora-Site-Id` | Your `siteKey` (`nx_site_...`) |
| `X-Nexora-Timestamp` | Current Unix epoch seconds (must be within ±300 seconds) |
| `X-Nexora-Nonce` | Cryptographically random per-request hex string |
| `X-Nexora-Signature` | `sha256=` + `hash_hmac('sha256', "$timestamp.$nonce.$rawBody", hash('sha256', $siteSecret))` |

For `GET` requests (`/api/v1/wordpress/config`), `$rawBody` is an empty string (`""`).

## Step 4: Usage Example in PHP

```php
require_once plugin_dir_path( __FILE__ ) . 'includes/class-nexora-cloud-client.php';

$client = Nexora_Cloud_Client::from_wp_config();

// 1. Verify connectivity
$verify = $client->verify_connection();

// 2. Fetch widget branding & active assistant config
$config = $client->get_remote_config();

// 3. Forward a visitor chat message
$reply = $client->send_chat_message(
    'Do you offer free shipping over $150?',
    'sess_' . wp_generate_uuid4(),
    '',
    home_url( '/shop' )
);
```

## Step 5: CORS Allowlist

Add your WordPress domain(s) to the backend's `ALLOWED_ORIGINS` environment variable if calling the API directly from browser JavaScript (server-to-server PHP calls do not require CORS).
