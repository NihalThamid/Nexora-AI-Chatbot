<?php
/**
 * Isolated Shadow DOM frontend widget loader, [nexora_chatbot] shortcode,
 * and Gutenberg block registration for maximum builder/theme compatibility
 * (Elementor, Gutenberg, Divi, Avada, Astra, Kadence).
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Nexora_Widget {
	public static function init(): void {
		add_action( 'wp_enqueue_scripts', array( self::class, 'enqueue_widget' ) );
		add_action( 'wp_footer', array( self::class, 'render_mount_point' ) );
		add_shortcode( 'nexora_chatbot', array( self::class, 'render_shortcode' ) );
		add_action( 'init', array( self::class, 'register_block' ) );
	}

	public static function enqueue_widget(): void {
		if ( is_admin() ) {
			return;
		}
		wp_enqueue_script(
			'nexora-widget',
			NEXORA_PLUGIN_URL . 'assets/js/nexora-widget.js',
			array(),
			NEXORA_VERSION,
			true
		);
		wp_localize_script(
			'nexora-widget',
			'nexoraWidgetConfig',
			array(
				'endpoint'     => esc_url_raw( rest_url( 'nexora/v1/chat' ) ),
				'brandName'    => esc_html( get_bloginfo( 'name' ) . ' Assistant' ),
				'primaryColor' => '#7F54B3',
				'greeting'     => 'Welcome! How can I help you today?',
			)
		);
	}

	public static function render_mount_point(): void {
		if ( is_admin() ) {
			return;
		}
		echo '<div id="nexora-chatbot-host" data-nexora-isolated="true"></div>';
	}

	public static function render_shortcode( array $atts = array() ): string {
		$atts = shortcode_atts( array( 'mode' => 'floating' ), $atts, 'nexora_chatbot' );
		return sprintf(
			'<div class="nexora-embed-slot" data-nexora-mode="%s"></div>',
			esc_attr( (string) $atts['mode'] )
		);
	}

	public static function register_block(): void {
		$block_dir = NEXORA_PLUGIN_DIR . 'blocks/nexora-chatbot';
		if ( file_exists( $block_dir . '/block.json' ) && function_exists( 'register_block_type' ) ) {
			register_block_type( $block_dir );
		}
	}
}
