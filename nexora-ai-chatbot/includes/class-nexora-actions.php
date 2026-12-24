<?php
/**
 * Allowlisted, permission-controlled Agentic Action Registry.
 * Blocks arbitrary PHP, SQL, shell commands, or unrestricted WP admin calls.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Nexora_Actions {
	private const ALLOWLIST = array(
		'search_products',
		'get_product_details',
		'compare_products',
		'add_to_cart',
		'search_services',
		'create_lead',
		'check_availability',
		'create_booking_request',
		'lookup_order',
		'send_webhook',
	);

	public static function execute( string $action_name, array $args, ?int $conversation_id = null ): array {
		$started = microtime( true );
		if ( ! in_array( $action_name, self::ALLOWLIST, true ) ) {
			self::log( $conversation_id, $action_name, 'blocked', $args, 'Action not in allowlist.', 0 );
			return array( 'ok' => false, 'error' => 'Action blocked by security policy.' );
		}

		$result = match ( $action_name ) {
			'search_products' => array(
				'ok'       => true,
				'products' => Nexora_WooCommerce::search_products(
					sanitize_text_field( (string) ( $args['query'] ?? '' ) ),
					isset( $args['maxPrice'] ) ? (float) $args['maxPrice'] : null
				),
			),
			'add_to_cart' => Nexora_WooCommerce::add_to_cart(
				absint( $args['productId'] ?? 0 ),
				absint( $args['quantity'] ?? 1 )
			),
			'lookup_order' => self::handle_lookup_order( $args ),
			'create_lead'  => self::handle_create_lead( $args ),
			'send_webhook' => self::handle_send_webhook( $args ),
			default        => array( 'ok' => false, 'error' => 'Action adapter pending configuration.' ),
		};

		$duration = (int) round( ( microtime( true ) - $started ) * 1000 );
		self::log(
			$conversation_id,
			$action_name,
			! empty( $result['ok'] ) ? 'executed' : 'failed',
			$args,
			wp_json_encode( $result ),
			$duration
		);
		return $result;
	}

	private static function handle_lookup_order( array $args ): array {
		$num   = sanitize_text_field( (string) ( $args['orderNumber'] ?? '' ) );
		$email = sanitize_email( (string) ( $args['email'] ?? '' ) );
		if ( '' === $num || '' === $email ) {
			return array( 'ok' => false, 'error' => 'Both order number and matching email are required.' );
		}
		$order = Nexora_WooCommerce::verified_order_lookup( $num, $email );
		return $order ? array( 'ok' => true, 'order' => $order ) : array( 'ok' => false, 'error' => 'No matching order found.' );
	}

	private static function handle_create_lead( array $args ): array {
		global $wpdb;
		$name  = sanitize_text_field( (string) ( $args['name'] ?? '' ) );
		$email = sanitize_email( (string) ( $args['email'] ?? '' ) );
		if ( '' === $name || ! is_email( $email ) ) {
			return array( 'ok' => false, 'error' => 'Valid name and email are required.' );
		}
		$wpdb->insert(
			Nexora_DB::table( 'leads' ),
			array(
				'name'             => $name,
				'email'            => $email,
				'company'          => sanitize_text_field( (string) ( $args['company'] ?? '' ) ),
				'service_interest' => sanitize_text_field( (string) ( $args['serviceInterest'] ?? 'General' ) ),
				'budget_range'     => sanitize_text_field( (string) ( $args['budgetRange'] ?? '' ) ),
				'score'            => 75,
				'status'           => 'new',
				'consent_granted'  => 1,
				'source'           => 'wp_widget',
				'notes'            => sanitize_textarea_field( (string) ( $args['notes'] ?? '' ) ),
			),
			array( '%s', '%s', '%s', '%s', '%s', '%d', '%s', '%d', '%s', '%s' )
		);
		return array( 'ok' => true, 'lead_id' => (int) $wpdb->insert_id );
	}

	private static function handle_send_webhook( array $args ): array {
		$url = esc_url_raw( (string) ( $args['url'] ?? '' ) );
		if ( ! Nexora_Security::is_safe_public_url( $url ) ) {
			return array( 'ok' => false, 'error' => 'Blocked unsafe or private webhook URL.' );
		}
		$payload = wp_json_encode( $args['payload'] ?? array() );
		$secret  = (string) get_option( 'nexora_webhook_secret', wp_salt( 'nonce' ) );
		$headers = array_merge(
			array( 'Content-Type' => 'application/json' ),
			Nexora_Security::sign_webhook( (string) $payload, $secret )
		);
		$res = wp_safe_remote_post( $url, array( 'timeout' => 8, 'headers' => $headers, 'body' => $payload ) );
		if ( is_wp_error( $res ) ) {
			return array( 'ok' => false, 'error' => $res->get_error_message() );
		}
		return array( 'ok' => true, 'status_code' => (int) wp_remote_retrieve_response_code( $res ) );
	}

	private static function log( ?int $conv_id, string $name, string $status, array $input, string $summary, int $duration ): void {
		global $wpdb;
		$wpdb->insert(
			Nexora_DB::table( 'actions' ),
			array(
				'conversation_id' => $conv_id,
				'action_name'     => $name,
				'status'          => $status,
				'input_json'      => wp_json_encode( $input ),
				'result_summary'  => mb_substr( $summary, 0, 500 ),
				'duration_ms'     => $duration,
			),
			array( '%d', '%s', '%s', '%s', '%s', '%d' )
		);
	}
}
