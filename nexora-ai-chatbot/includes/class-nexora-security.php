<?php
/**
 * Security utilities: AES-256-GCM encryption, HMAC webhook signing,
 * rate limiting, prompt input sanitization, and SSRF validation.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Nexora_Security {
	private const CIPHER = 'aes-256-gcm';

	private static function derive_key(): string {
		$material = defined( 'NEXORA_ENCRYPTION_KEY' ) && NEXORA_ENCRYPTION_KEY
			? (string) NEXORA_ENCRYPTION_KEY
			: ( wp_salt( 'auth' ) . wp_salt( 'secure_auth' ) );
		return hash( 'sha256', $material, true );
	}

	public static function encrypt_secret( string $plaintext ): string {
		if ( '' === $plaintext || ! function_exists( 'openssl_encrypt' ) ) {
			return '';
		}
		$iv  = random_bytes( 12 );
		$tag = '';
		$encrypted = openssl_encrypt( $plaintext, self::CIPHER, self::derive_key(), OPENSSL_RAW_DATA, $iv, $tag );
		if ( false === $encrypted ) {
			return '';
		}
		return base64_encode( $iv . $tag . $encrypted );
	}

	public static function decrypt_secret( string $encoded ): string {
		if ( '' === $encoded || ! function_exists( 'openssl_decrypt' ) ) {
			return '';
		}
		$raw = base64_decode( $encoded, true );
		if ( false === $raw || strlen( $raw ) <= 28 ) {
			return '';
		}
		$iv        = substr( $raw, 0, 12 );
		$tag       = substr( $raw, 12, 16 );
		$encrypted = substr( $raw, 28 );
		$decrypted = openssl_decrypt( $encrypted, self::CIPHER, self::derive_key(), OPENSSL_RAW_DATA, $iv, $tag );
		return false === $decrypted ? '' : $decrypted;
	}

	public static function sign_webhook( string $payload, string $secret ): array {
		$timestamp = (string) time();
		$signature = hash_hmac( 'sha256', $timestamp . '.' . $payload, $secret );
		return array(
			'X-Nexora-Timestamp' => $timestamp,
			'X-Nexora-Signature' => 'sha256=' . $signature,
		);
	}

	public static function is_safe_public_url( string $url ): bool {
		$validated = wp_http_validate_url( $url );
		if ( false === $validated ) {
			return false;
		}
		$parts = wp_parse_url( $validated );
		if ( ! is_array( $parts ) || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return false;
		}
		if ( ! in_array( strtolower( $parts['scheme'] ), array( 'http', 'https' ), true ) ) {
			return false;
		}
		return true;
	}

	public static function check_rate_limit( string $bucket, int $limit_per_min = 30 ): bool {
		$key   = 'nexora_rl_' . md5( $bucket );
		$count = (int) get_transient( $key );
		if ( $count >= $limit_per_min ) {
			return false;
		}
		set_transient( $key, $count + 1, MINUTE_IN_SECONDS );
		return true;
	}

	public static function sanitize_prompt_text( string $text, int $max_len = 4000 ): string {
		$clean = wp_strip_all_tags( $text );
		$clean = str_replace( "\0", '', $clean );
		return mb_substr( trim( $clean ), 0, $max_len );
	}
}
