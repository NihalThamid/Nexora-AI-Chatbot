<?php
/**
 * Hybrid AI Provider Engine with pluggable provider adapters.
 * Supports BYOK (configured via wp-config.php constants or encrypted options)
 * and Managed Nexora Cloud proxy mode.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

interface Nexora_Provider_Adapter {
	public function id(): string;
	public function test_connection( string $model = '' ): array;
	public function generate( array $messages, string $system_prompt, array $options = array() ): array;
}

final class Nexora_Gemini_Adapter implements Nexora_Provider_Adapter {
	public function id(): string {
		return 'gemini';
	}

	private function api_key(): string {
		if ( defined( 'NEXORA_GEMINI_API_KEY' ) && NEXORA_GEMINI_API_KEY ) {
			return (string) NEXORA_GEMINI_API_KEY;
		}
		$keys = get_option( 'nexora_encrypted_keys', array() );
		return is_array( $keys ) && ! empty( $keys['gemini'] )
			? Nexora_Security::decrypt_secret( (string) $keys['gemini'] )
			: '';
	}

	public function test_connection( string $model = 'gemini-helium' ): array {
		$key = $this->api_key();
		if ( '' === $key ) {
			return array( 'ok' => false, 'message' => 'Gemini API key is not configured on the server.' );
		}
		$res = $this->generate(
			array( array( 'role' => 'user', 'content' => 'Reply READY' ) ),
			'Respond with one word only.',
			array( 'model' => $model ?: 'gemini-helium' )
		);
		return array(
			'ok'      => ! empty( $res['ok'] ),
			'message' => $res['ok'] ? 'Connected to Gemini.' : (string) ( $res['error'] ?? 'Connection failed.' ),
		);
	}

	public function generate( array $messages, string $system_prompt, array $options = array() ): array {
		$key = $this->api_key();
		if ( '' === $key ) {
			return array( 'ok' => false, 'error' => 'Missing Gemini API key.' );
		}
		$model = sanitize_text_field( (string) ( $options['model'] ?? 'gemini-helium' ) );
		$endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';

		$body = array(
			'model'              => $model,
			'input'              => $messages,
			'system_instruction' => $system_prompt,
			'store'              => false,
		);

		$response = wp_safe_remote_post(
			$endpoint,
			array(
				'timeout' => 30,
				'headers' => array(
					'Content-Type'   => 'application/json',
					'x-goog-api-key' => $key,
				),
				'body'    => wp_json_encode( $body ),
			)
		);

		if ( is_wp_error( $response ) ) {
			return array( 'ok' => false, 'error' => $response->get_error_message() );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$json = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		if ( $code < 200 || $code >= 300 || ! is_array( $json ) ) {
			return array( 'ok' => false, 'error' => 'Upstream HTTP ' . $code );
		}

		return array(
			'ok'   => true,
			'text' => (string) ( $json['output_text'] ?? '' ),
			'raw'  => $json,
		);
	}
}

final class Nexora_AI_Engine {
	public static function get_adapter( string $provider ): ?Nexora_Provider_Adapter {
		$adapters = array(
			'gemini' => new Nexora_Gemini_Adapter(),
		);
		/**
		 * Filter allows third-party or Pro adapters (OpenAI, Anthropic, compatible endpoints)
		 * to register without modifying core engine code.
		 */
		$adapters = apply_filters( 'nexora_ai_provider_adapters', $adapters );
		return $adapters[ $provider ] ?? null;
	}
}
