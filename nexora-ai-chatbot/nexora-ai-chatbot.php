<?php
/**
 * Plugin Name:       Nexora AI Chatbot
 * Plugin URI:        https://nexora-ai.example
 * Description:       More Than a Chatbot. Your Website's AI Sales Agent. Hybrid BYOK & Managed AI business assistant with WooCommerce intelligence, RAG knowledge engine, lead generation, agentic actions, and isolated Shadow DOM widget.
 * Version:           1.0.0
 * Requires at least: 6.2
 * Requires PHP:      8.1
 * Author:            Nihal Thamid
 * Author URI:        https://nexora-ai.example
 * License:           GPL-2.0-or-later
 * Text Domain:       nexora-ai-chatbot
 * Domain Path:       /languages
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'NEXORA_VERSION', '1.0.0' );
define( 'NEXORA_PLUGIN_FILE', __FILE__ );
define( 'NEXORA_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'NEXORA_PLUGIN_URL', plugin_dir_url( __FILE__ ) );

require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-security.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-db.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-ai-engine.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-woocommerce.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-actions.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-cloud-client.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-rest-api.php';
require_once NEXORA_PLUGIN_DIR . 'includes/class-nexora-widget.php';

final class Nexora_AI_Chatbot {
	private static ?self $instance = null;

	public static function instance(): self {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	private function __construct() {
		add_action( 'init', array( $this, 'load_textdomain' ) );
		add_action( 'plugins_loaded', array( $this, 'maybe_migrate_db' ) );
		add_action( 'admin_menu', array( $this, 'register_admin_menu' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_assets' ) );
		add_action( 'rest_api_init', array( Nexora_REST_API::class, 'register_routes' ) );
		add_action( 'wp_ajax_nexora_verify_cloud', array( Nexora_Cloud_Client::class, 'handle_admin_verify_ajax' ) );
		add_action( 'nexora_scheduled_knowledge_sync', array( $this, 'run_scheduled_sync' ) );

		Nexora_Widget::init();
	}

	public function load_textdomain(): void {
		load_plugin_textdomain(
			'nexora-ai-chatbot',
			false,
			dirname( plugin_basename( __FILE__ ) ) . '/languages'
		);
	}

	public function maybe_migrate_db(): void {
		$installed = get_option( 'nexora_db_version', '0.0.0' );
		if ( version_compare( (string) $installed, Nexora_DB::SCHEMA_VERSION, '<' ) ) {
			Nexora_DB::install();
		}
	}

	public function register_admin_menu(): void {
		add_menu_page(
			__( 'Nexora AI Chatbot', 'nexora-ai-chatbot' ),
			__( 'Nexora AI', 'nexora-ai-chatbot' ),
			'manage_options',
			'nexora-ai-chatbot',
			array( $this, 'render_admin_page' ),
			'dashicons-format-chat',
			56
		);
	}

	public function enqueue_admin_assets( string $hook ): void {
		if ( 'toplevel_page_nexora-ai-chatbot' !== $hook ) {
			return;
		}
		wp_enqueue_style(
			'nexora-admin-style',
			NEXORA_PLUGIN_URL . 'assets/css/nexora-admin.css',
			array(),
			NEXORA_VERSION
		);
		wp_enqueue_script(
			'nexora-admin-script',
			NEXORA_PLUGIN_URL . 'assets/js/nexora-admin.js',
			array( 'wp-api-fetch' ),
			NEXORA_VERSION,
			true
		);
		wp_localize_script(
			'nexora-admin-script',
			'nexoraAdminConfig',
			array(
				'restUrl'        => esc_url_raw( rest_url( 'nexora/v1/' ) ),
				'nonce'          => wp_create_nonce( 'wp_rest' ),
				'adminNonce'     => wp_create_nonce( 'nexora_admin_nonce' ),
				'ajaxUrl'        => esc_url_raw( admin_url( 'admin-ajax.php' ) ),
				'cloudConnected' => Nexora_Cloud_Client::from_wp_config()->is_configured(),
				'hasWooCommerce' => Nexora_WooCommerce::is_active(),
				'version'        => NEXORA_VERSION,
				'siteUrl'        => esc_url_raw( home_url() ),
			)
		);
	}

	public function render_admin_page(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to access Nexora AI Chatbot.', 'nexora-ai-chatbot' ) );
		}
		?>
		<div class="wrap nexora-admin-wrap">
			<h1><?php echo esc_html__( 'Nexora AI Chatbot', 'nexora-ai-chatbot' ); ?></h1>
			<p class="nexora-tagline"><?php echo esc_html__( "More Than a Chatbot. Your Website's AI Sales Agent.", 'nexora-ai-chatbot' ); ?></p>
			<div id="nexora-admin-root"></div>
		</div>
		<?php
	}

	public function run_scheduled_sync(): void {
		// Triggers incremental knowledge re-indexing via WP-Cron without blocking front-end requests.
		do_action( 'nexora_knowledge_sync_tick' );
	}
}

register_activation_hook(
	__FILE__,
	static function (): void {
		Nexora_DB::install();
		if ( ! wp_next_scheduled( 'nexora_scheduled_knowledge_sync' ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', 'nexora_scheduled_knowledge_sync' );
		}
		flush_rewrite_rules();
	}
);

register_deactivation_hook(
	__FILE__,
	static function (): void {
		$timestamp = wp_next_scheduled( 'nexora_scheduled_knowledge_sync' );
		if ( $timestamp ) {
			wp_unschedule_event( $timestamp, 'nexora_scheduled_knowledge_sync' );
		}
		flush_rewrite_rules();
	}
);

Nexora_AI_Chatbot::instance();
