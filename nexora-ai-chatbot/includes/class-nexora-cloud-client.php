<?php
/**
 * Nexora AI Cloud Backend Client (HMAC-SHA256 Signed)
 *
 * Connects the WordPress plugin to the centralized Nexora Cloud Run backend
 * (/api/v1/wordpress/*) using per-site credentials, timestamp validation,
 * random nonces, and HMAC-SHA256 signatures matching server/auth.ts.
 *
 * Developer: Nihal Thamid
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Nexora_Cloud_Client {

	/** @var string */
	private $base_url;

	/** @var string */
	private $site_key;

	/** @var string */
	private $site_secret;

	public function __construct( string $base_url, string $site_key, string $site_secret ) {
		$this->base_url    = untrailingslashit( esc_url_raw( $base_url ) );
		$this->site_key    = sanitize_text_field( $site_key );
		$this->site_secret = trim( $site_secret );
	}

	/**
	 * Load credentials from WordPress constants (recommended in wp-config.php)
	 * with fallback to plugin options.
	 */
	public static function from_wp_config(): self {
		$base_url = defined( 'NEXORA_CLOUD_URL' )
			? NEXORA_CLOUD_URL
			: (string) get_option( 'nexora_cloud_url', '' );
		$site_key = defined( 'NEXORA_SITE_KEY' )
			? NEXORA_SITE_KEY
			: (string) get_option( 'nexora_site_key', '' );
		$site_secret = defined( 'NEXORA_SITE_SECRET' )
			? NEXORA_SITE_SECRET
			: (string) get_option( 'nexora_site_secret', '' );

		return new self( $base_url, $site_key, $site_secret );
	}

	/** Check whether all cloud connection credentials are configured. */
	public function is_configured(): bool {
		return '' !== $this->base_url && '' !== $this->site_key && '' !== $this->site_secret;
	}

	/**
	 * Build HMAC-SHA256 authentication headers matching server/auth.ts.
	 * Signing key is hex(sha256($site_secret)) so the cloud server never stores
	 * the plaintext site secret.
	 */
	private function build_signed_headers( string $raw_body ): array {
		$timestamp  = (string) time();
		$nonce      = bin2hex( random_bytes( 16 ) );
		$secret_key = hash( 'sha256', $this->site_secret );
		$message    = $timestamp . '.' . $nonce . '.' . $raw_body;
		$signature  = 'sha256=' . hash_hmac( 'sha256', $message, $secret_key );

		return array(
			'Content-Type'        => 'application/json',
			'Accept'              => 'application/json',
			'X-Nexora-Site-Id'    => $this->site_key,
			'X-Nexora-Timestamp'  => $timestamp,
			'X-Nexora-Nonce'      => $nonce,
			'X-Nexora-Signature'  => $signature,
		);
	}

	/**
	 * Execute a signed POST request via wp_remote_post().
	 */
	private function post( string $path, array $payload ) {
		if ( empty( $this->base_url ) || empty( $this->site_key ) || empty( $this->site_secret ) ) {
			return new WP_Error( 'nexora_not_configured', 'Nexora cloud URL, site key, or site secret is missing.' );
		}

		$raw_body = wp_json_encode( $payload );
		if ( false === $raw_body ) {
			return new WP_Error( 'nexora_encode_error', 'Failed to encode JSON payload.' );
		}

		$response = wp_safe_remote_post(
			$this->base_url . $path,
			array(
				'timeout' => 30,
				'headers' => $this->build_signed_headers( $raw_body ),
				'body'    => $raw_body,
			)
		);

		return $this->parse_response( $response );
	}

	/**
	 * Execute a signed GET request via wp_safe_remote_get().
	 */
	private function get( string $path ) {
		if ( ! $this->is_configured() ) {
			return new WP_Error( 'nexora_not_configured', 'Nexora cloud URL, site key, or site secret is missing.' );
		}

		$response = wp_safe_remote_get(
			$this->base_url . $path,
			array(
				'timeout' => 15,
				'headers' => $this->build_signed_headers( '' ),
			)
		);

		return $this->parse_response( $response );
	}

	/**
	 * Decode API envelope { success, message, data, error }.
	 */
	private function parse_response( $response ) {
		if ( is_wp_error( $response ) ) {
			return $response;
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$body = (string) wp_remote_retrieve_body( $response );
		$json = json_decode( $body, true );

		if ( $code < 200 || $code >= 300 || ! is_array( $json ) || empty( $json['success'] ) ) {
			$msg = is_array( $json ) && isset( $json['message'] )
				? sanitize_text_field( (string) $json['message'] )
				: 'Unexpected response from Nexora Cloud API (HTTP ' . $code . ').';
			return new WP_Error( 'nexora_api_error', $msg, array( 'status' => $code ) );
		}

		return $json['data'] ?? array();
	}

	/** Verify credentials against POST /api/v1/wordpress/verify. */
	public function verify_connection() {
		return $this->post( '/api/v1/wordpress/verify', array() );
	}

	/** Fetch active assistant and widget config via GET /api/v1/wordpress/config. */
	public function get_remote_config() {
		return $this->get( '/api/v1/wordpress/config' );
	}

	/** Send a visitor message via POST /api/v1/wordpress/chat. */
	public function send_chat_message( string $message, string $session_id, string $conversation_id = '', string $page_url = '' ) {
		$payload = array(
			'message'     => sanitize_textarea_field( $message ),
			'sessionId'   => sanitize_text_field( $session_id ),
			'visitorPage' => esc_url_raw( $page_url ),
		);
		if ( '' !== $conversation_id ) {
			$payload['conversationId'] = sanitize_text_field( $conversation_id );
		}
		return $this->post( '/api/v1/wordpress/chat', $payload );
	}

	/** Report token usage telemetry via POST /api/v1/wordpress/usage. */
	public function report_usage( int $tokens_in, int $tokens_out, int $latency_ms = 0, string $model = 'gemini-3.5-flash-lite' ) {
		return $this->post(
			'/api/v1/wordpress/usage',
			array(
				'tokensIn'  => max( 0, $tokens_in ),
				'tokensOut' => max( 0, $tokens_out ),
				'latencyMs' => max( 0, $latency_ms ),
				'model'     => sanitize_text_field( $model ),
				'operation' => 'chat',
			)
		);
	}

	/**
	 * Example admin-only WordPress AJAX verification endpoint handler.
	 * Hook with: add_action( 'wp_ajax_nexora_verify_cloud', array( 'Nexora_Cloud_Client', 'handle_admin_verify_ajax' ) );
	 */
	public static function handle_admin_verify_ajax(): void {
		check_ajax_referer( 'nexora_admin_nonce', 'nonce' );

		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => 'Insufficient permissions.' ), 403 );
		}

		$client = self::from_wp_config();
		$result = $client->verify_connection();

		if ( is_wp_error( $result ) ) {
			wp_send_json_error( array( 'message' => esc_html( $result->get_error_message() ) ), 400 );
		}

		wp_send_json_success( $result );
	}
}
