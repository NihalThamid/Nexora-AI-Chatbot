<?php
/**
 * Uninstall cleanup handler for Nexora AI Chatbot.
 * Deletes custom tables only when administrator explicitly enables data deletion.
 */

declare(strict_types=1);

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

$settings = get_option( 'nexora_settings', array() );
$delete_data = is_array( $settings ) && ! empty( $settings['uninstall_delete_data'] );

if ( $delete_data ) {
	global $wpdb;
	$tables = array(
		'nexora_bots',
		'nexora_conversations',
		'nexora_messages',
		'nexora_knowledge',
		'nexora_knowledge_chunks',
		'nexora_leads',
		'nexora_actions',
		'nexora_workflows',
		'nexora_events',
		'nexora_usage_logs',
		'nexora_integrations',
		'nexora_widget_settings',
	);
	foreach ( $tables as $table ) {
		// Table names are strictly hardcoded allowlisted identifiers.
		$full_name = $wpdb->prefix . $table;
		$wpdb->query( "DROP TABLE IF EXISTS `{$full_name}`" ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}
	delete_option( 'nexora_settings' );
	delete_option( 'nexora_db_version' );
	delete_option( 'nexora_encrypted_keys' );
}
