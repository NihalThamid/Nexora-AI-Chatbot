<?php
/**
 * Custom database schema installer and versioned migrations for Nexora AI Chatbot.
 * Creates all 12 wp_nexora_* tables using dbDelta with appropriate indexes.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Nexora_DB {
	public const SCHEMA_VERSION = '1.0.0';

	public static function table( string $suffix ): string {
		global $wpdb;
		return $wpdb->prefix . 'nexora_' . $suffix;
	}

	public static function install(): void {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		$charset = $wpdb->get_charset_collate();

		$sql = array();

		$sql[] = 'CREATE TABLE ' . self::table( 'bots' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			slug varchar(64) NOT NULL,
			name varchar(120) NOT NULL,
			role varchar(120) NOT NULL DEFAULT '',
			status varchar(20) NOT NULL DEFAULT 'active',
			provider varchar(40) NOT NULL DEFAULT 'gemini',
			model varchar(80) NOT NULL DEFAULT 'gemini-helium',
			system_prompt longtext NOT NULL,
			greeting text NOT NULL,
			language varchar(16) NOT NULL DEFAULT 'en',
			config_json longtext NOT NULL,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			UNIQUE KEY slug (slug),
			KEY status (status)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'conversations' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			session_id varchar(96) NOT NULL,
			bot_id bigint(20) unsigned NOT NULL,
			visitor_name varchar(120) NOT NULL DEFAULT 'Visitor',
			visitor_email varchar(180) DEFAULT NULL,
			visitor_page varchar(300) NOT NULL DEFAULT '/',
			language varchar(16) NOT NULL DEFAULT 'en',
			intent varchar(64) NOT NULL DEFAULT 'general',
			sentiment varchar(24) NOT NULL DEFAULT 'neutral',
			status varchar(24) NOT NULL DEFAULT 'open',
			human_takeover tinyint(1) NOT NULL DEFAULT 0,
			assigned_user_id bigint(20) unsigned DEFAULT NULL,
			attributed_value decimal(12,2) NOT NULL DEFAULT 0.00,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY session_id (session_id),
			KEY bot_status (bot_id, status),
			KEY updated_at (updated_at)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'messages' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			conversation_id bigint(20) unsigned NOT NULL,
			role varchar(20) NOT NULL,
			content longtext NOT NULL,
			citations_json longtext DEFAULT NULL,
			tool_calls_json longtext DEFAULT NULL,
			tokens_used int(11) unsigned NOT NULL DEFAULT 0,
			latency_ms int(11) unsigned NOT NULL DEFAULT 0,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY conversation_created (conversation_id, created_at)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'knowledge' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			title varchar(180) NOT NULL,
			source_type varchar(32) NOT NULL DEFAULT 'page',
			source_url varchar(500) DEFAULT NULL,
			content_hash char(64) NOT NULL,
			chunk_count int(11) unsigned NOT NULL DEFAULT 0,
			status varchar(24) NOT NULL DEFAULT 'indexed',
			schedule varchar(24) NOT NULL DEFAULT 'manual',
			error_message text DEFAULT NULL,
			last_synced_at datetime DEFAULT NULL,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			UNIQUE KEY content_hash (content_hash),
			KEY status (status)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'knowledge_chunks' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			knowledge_id bigint(20) unsigned NOT NULL,
			chunk_index int(11) unsigned NOT NULL DEFAULT 0,
			content longtext NOT NULL,
			keywords text DEFAULT NULL,
			token_estimate int(11) unsigned NOT NULL DEFAULT 0,
			embedding_json longtext DEFAULT NULL,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY knowledge_id (knowledge_id)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'leads' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			name varchar(120) NOT NULL,
			email varchar(180) NOT NULL,
			company varchar(120) DEFAULT NULL,
			service_interest varchar(180) NOT NULL,
			budget_range varchar(80) NOT NULL DEFAULT '',
			score tinyint(3) unsigned NOT NULL DEFAULT 50,
			status varchar(24) NOT NULL DEFAULT 'new',
			consent_granted tinyint(1) NOT NULL DEFAULT 0,
			source varchar(120) NOT NULL DEFAULT 'widget',
			notes text DEFAULT NULL,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			UNIQUE KEY email (email),
			KEY status_score (status, score)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'actions' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			conversation_id bigint(20) unsigned DEFAULT NULL,
			action_name varchar(64) NOT NULL,
			status varchar(28) NOT NULL,
			input_json longtext NOT NULL,
			result_summary text DEFAULT NULL,
			duration_ms int(11) unsigned NOT NULL DEFAULT 0,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY action_created (action_name, created_at)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'workflows' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			name varchar(140) NOT NULL,
			trigger_event varchar(80) NOT NULL,
			active tinyint(1) NOT NULL DEFAULT 1,
			nodes_json longtext NOT NULL,
			runs_count int(11) unsigned NOT NULL DEFAULT 0,
			last_run_at datetime DEFAULT NULL,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY active_trigger (active, trigger_event)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'events' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			event_type varchar(64) NOT NULL,
			conversation_id bigint(20) unsigned DEFAULT NULL,
			payload_json longtext DEFAULT NULL,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY event_type_created (event_type, created_at)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'usage_logs' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			provider varchar(40) NOT NULL,
			model varchar(80) NOT NULL,
			tokens_in int(11) unsigned NOT NULL DEFAULT 0,
			tokens_out int(11) unsigned NOT NULL DEFAULT 0,
			latency_ms int(11) unsigned NOT NULL DEFAULT 0,
			estimated_cost decimal(10,6) NOT NULL DEFAULT 0.000000,
			created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			KEY created_at (created_at)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'integrations' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			slug varchar(48) NOT NULL,
			status varchar(24) NOT NULL DEFAULT 'not_configured',
			config_encrypted longtext DEFAULT NULL,
			last_sync_at datetime DEFAULT NULL,
			PRIMARY KEY (id),
			UNIQUE KEY slug (slug)
		) $charset;";

		$sql[] = 'CREATE TABLE ' . self::table( 'widget_settings' ) . " (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			bot_id bigint(20) unsigned NOT NULL DEFAULT 0,
			settings_json longtext NOT NULL,
			custom_css text DEFAULT NULL,
			updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (id),
			UNIQUE KEY bot_id (bot_id)
		) $charset;";

		foreach ( $sql as $statement ) {
			dbDelta( $statement );
		}

		update_option( 'nexora_db_version', self::SCHEMA_VERSION );

		// Seed one default assistant if none exist yet.
		$existing = (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . self::table( 'bots' ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		if ( 0 === $existing ) {
			$wpdb->insert(
				self::table( 'bots' ),
				array(
					'slug'          => 'nexora-sales-agent',
					'name'          => 'Nexora Sales Agent',
					'role'          => 'AI Commerce & Lead Specialist',
					'status'        => 'active',
					'provider'      => 'gemini',
					'model'         => 'gemini-helium',
					'system_prompt' => 'You are Nexora, the website AI assistant. Prioritize verified knowledge and WooCommerce product facts. Never invent prices, stock status, or order data.',
					'greeting'      => 'Welcome! How can I help you today?',
					'language'      => 'en',
					'config_json'   => wp_json_encode( array( 'enable_commerce' => true, 'enable_leads' => true ) ),
				),
				array( '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s' )
			);
		}
	}
}
