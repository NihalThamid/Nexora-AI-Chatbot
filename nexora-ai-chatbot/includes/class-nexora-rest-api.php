<?php
/**
 * WordPress REST API controller under namespace nexora/v1.
 * Admin endpoints require manage_options capability + REST nonce.
 * Public chat endpoints enforce rate limiting and strict input sanitization.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Nexora_REST_API {
	private const NAMESPACE = 'nexora/v1';

	public static function register_routes(): void {
		register_rest_route(
			self::NAMESPACE,
			'/bots',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( self::class, 'get_bots' ),
					'permission_callback' => array( self::class, 'can_manage' ),
				),
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( self::class, 'create_bot' ),
					'permission_callback' => array( self::class, 'can_manage' ),
				),
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/providers/test',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( self::class, 'test_provider' ),
				'permission_callback' => array( self::class, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/chat',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( self::class, 'handle_chat' ),
				'permission_callback' => '__return_true',
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/conversations',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( self::class, 'get_conversations' ),
				'permission_callback' => array( self::class, 'can_manage' ),
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/leads',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( self::class, 'get_leads' ),
				'permission_callback' => array( self::class, 'can_manage' ),
			)
		);
	}

	public static function can_manage(): bool {
		return current_user_can( 'manage_options' );
	}

	public static function get_bots(): WP_REST_Response {
		global $wpdb;
		$table = Nexora_DB::table( 'bots' );
		$rows  = $wpdb->get_results( "SELECT id, slug, name, role, status, provider, model, greeting, language, updated_at FROM {$table} ORDER BY id DESC", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return rest_ensure_response( $rows ?: array() );
	}

	public static function create_bot( WP_REST_Request $req ): WP_REST_Response|WP_Error {
		global $wpdb;
		$name = sanitize_text_field( (string) $req->get_param( 'name' ) );
		if ( strlen( $name ) < 2 ) {
			return new WP_Error( 'invalid_name', 'Bot name is required.', array( 'status' => 400 ) );
		}
		$wpdb->insert(
			Nexora_DB::table( 'bots' ),
			array(
				'slug'          => sanitize_title( $name ) . '-' . wp_rand( 100, 999 ),
				'name'          => $name,
				'role'          => sanitize_text_field( (string) $req->get_param( 'role' ) ),
				'status'        => 'active',
				'provider'      => sanitize_key( (string) ( $req->get_param( 'provider' ) ?: 'gemini' ) ),
				'model'         => sanitize_text_field( (string) ( $req->get_param( 'model' ) ?: 'gemini-helium' ) ),
				'system_prompt' => sanitize_textarea_field( (string) $req->get_param( 'system_prompt' ) ),
				'greeting'      => sanitize_text_field( (string) ( $req->get_param( 'greeting' ) ?: 'Hello! How can I help?' ) ),
				'language'      => sanitize_key( (string) ( $req->get_param( 'language' ) ?: 'en' ) ),
				'config_json'   => wp_json_encode( array() ),
			),
			array( '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s' )
		);
		return rest_ensure_response( array( 'id' => (int) $wpdb->insert_id, 'name' => $name ) );
	}

	public static function test_provider( WP_REST_Request $req ): WP_REST_Response|WP_Error {
		$provider = sanitize_key( (string) ( $req->get_param( 'provider' ) ?: 'gemini' ) );
		$adapter  = Nexora_AI_Engine::get_adapter( $provider );
		if ( ! $adapter ) {
			return new WP_Error( 'adapter_missing', 'Provider adapter is not registered.', array( 'status' => 404 ) );
		}
		return rest_ensure_response( $adapter->test_connection( sanitize_text_field( (string) $req->get_param( 'model' ) ) ) );
	}

	public static function handle_chat( WP_REST_Request $req ): WP_REST_Response|WP_Error {
		$ip = sanitize_text_field( (string) ( $_SERVER['REMOTE_ADDR'] ?? 'anon' ) );
		if ( ! Nexora_Security::check_rate_limit( 'chat_' . $ip, 25 ) ) {
			return new WP_Error( 'rate_limited', 'Too many requests. Please wait a moment.', array( 'status' => 429 ) );
		}

		$message    = Nexora_Security::sanitize_prompt_text( (string) $req->get_param( 'message' ) );
		$session_id = sanitize_key( (string) ( $req->get_param( 'session_id' ) ?: wp_generate_uuid4() ) );
		if ( '' === $message ) {
			return new WP_Error( 'empty_message', 'Message cannot be empty.', array( 'status' => 400 ) );
		}

		global $wpdb;
		$bot_table  = Nexora_DB::table( 'bots' );
		$conv_table = Nexora_DB::table( 'conversations' );
		$msg_table  = Nexora_DB::table( 'messages' );

		$bot = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$bot_table} WHERE status = %s ORDER BY id ASC LIMIT 1", 'active' ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! $bot ) {
			return new WP_Error( 'no_bot', 'No active assistant found.', array( 'status' => 400 ) );
		}

		$conv = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$conv_table} WHERE session_id = %s ORDER BY id DESC LIMIT 1", $session_id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( ! $conv ) {
			$wpdb->insert(
				$conv_table,
				array(
					'session_id'   => $session_id,
					'bot_id'       => (int) $bot['id'],
					'visitor_page' => esc_url_raw( (string) ( $req->get_param( 'page_url' ) ?: '/' ) ),
				),
				array( '%s', '%d', '%s' )
			);
			$conv_id        = (int) $wpdb->insert_id;
			$human_takeover = false;
		} else {
			$conv_id        = (int) $conv['id'];
			$human_takeover = ! empty( $conv['human_takeover'] );
		}

		$wpdb->insert(
			$msg_table,
			array( 'conversation_id' => $conv_id, 'role' => 'user', 'content' => $message ),
			array( '%d', '%s', '%s' )
		);

		if ( $human_takeover ) {
			return rest_ensure_response(
				array(
					'conversation_id' => $conv_id,
					'session_id'      => $session_id,
					'human_takeover'  => true,
					'reply'           => 'A human agent is currently handling this conversation.',
				)
			);
		}

		$cloud_client = Nexora_Cloud_Client::from_wp_config();
		if ( $cloud_client->is_configured() ) {
			$cloud_res = $cloud_client->send_chat_message(
				$message,
				$session_id,
				(string) ( $conv['cloud_conversation_id'] ?? '' ),
				esc_url_raw( (string) ( $req->get_param( 'page_url' ) ?: home_url( '/' ) ) )
			);
			if ( is_wp_error( $cloud_res ) ) {
				return new WP_Error( 'cloud_error', $cloud_res->get_error_message(), array( 'status' => 502 ) );
			}
			$reply = (string) ( $cloud_res['reply'] ?? '' );
			$wpdb->insert(
				$msg_table,
				array( 'conversation_id' => $conv_id, 'role' => 'assistant', 'content' => $reply ),
				array( '%d', '%s', '%s' )
			);
			return rest_ensure_response(
				array(
					'conversation_id' => $conv_id,
					'session_id'      => $session_id,
					'reply'           => $reply,
					'citations'       => $cloud_res['citations'] ?? array(),
					'mode'            => 'cloud',
				)
			);
		}

		$adapter = Nexora_AI_Engine::get_adapter( (string) $bot['provider'] );
		if ( ! $adapter ) {
			return new WP_Error( 'provider_unavailable', 'Configured AI provider adapter unavailable.', array( 'status' => 502 ) );
		}

		$result = $adapter->generate(
			array( array( 'role' => 'user', 'content' => $message ) ),
			(string) $bot['system_prompt'],
			array( 'model' => (string) $bot['model'] )
		);
		if ( empty( $result['ok'] ) ) {
			return new WP_Error( 'ai_error', (string) ( $result['error'] ?? 'AI generation failed.' ), array( 'status' => 502 ) );
		}

		$reply = (string) ( $result['text'] ?? '' );
		$wpdb->insert(
			$msg_table,
			array( 'conversation_id' => $conv_id, 'role' => 'assistant', 'content' => $reply ),
			array( '%d', '%s', '%s' )
		);

		return rest_ensure_response(
			array(
				'conversation_id' => $conv_id,
				'session_id'      => $session_id,
				'reply'           => $reply,
			)
		);
	}

	public static function get_conversations(): WP_REST_Response {
		global $wpdb;
		$table = Nexora_DB::table( 'conversations' );
		$rows  = $wpdb->get_results( "SELECT * FROM {$table} ORDER BY updated_at DESC LIMIT 50", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return rest_ensure_response( $rows ?: array() );
	}

	public static function get_leads(): WP_REST_Response {
		global $wpdb;
		$table = Nexora_DB::table( 'leads' );
		$rows  = $wpdb->get_results( "SELECT * FROM {$table} ORDER BY created_at DESC LIMIT 100", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return rest_ensure_response( $rows ?: array() );
	}
}
