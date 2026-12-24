<?php
/**
 * Automatic WooCommerce detection and safe conversational commerce layer.
 * Never invents prices, stock status, or private order details.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Nexora_WooCommerce {
	public static function is_active(): bool {
		return class_exists( 'WooCommerce' ) && function_exists( 'wc_get_products' );
	}

	public static function search_products( string $query = '', ?float $max_price = null, int $limit = 6 ): array {
		if ( ! self::is_active() ) {
			return array();
		}
		$args = array(
			'status' => 'publish',
			'limit'  => min( 20, max( 1, $limit ) ),
		);
		if ( '' !== trim( $query ) ) {
			$args['s'] = sanitize_text_field( $query );
		}
		$products = wc_get_products( $args );
		$results  = array();
		foreach ( $products as $product ) {
			$price = (float) $product->get_price();
			if ( null !== $max_price && $price > $max_price ) {
				continue;
			}
			$results[] = array(
				'id'           => $product->get_id(),
				'sku'          => $product->get_sku(),
				'name'         => $product->get_name(),
				'price'        => $price,
				'currency'     => get_woocommerce_currency(),
				'stock_status' => $product->get_stock_status(),
				'stock_qty'    => $product->get_stock_quantity(),
				'url'          => $product->get_permalink(),
				'image'        => wp_get_attachment_image_url( (int) $product->get_image_id(), 'medium' ),
			);
		}
		return $results;
	}

	public static function add_to_cart( int $product_id, int $quantity = 1 ): array {
		if ( ! self::is_active() || null === WC()->cart ) {
			return array( 'ok' => false, 'error' => 'WooCommerce cart session unavailable.' );
		}
		$product = wc_get_product( $product_id );
		if ( ! $product || ! $product->is_in_stock() ) {
			return array( 'ok' => false, 'error' => 'Product is unavailable or out of stock.' );
		}
		$qty = max( 1, min( 10, $quantity ) );
		$key = WC()->cart->add_to_cart( $product_id, $qty );
		if ( ! $key ) {
			return array( 'ok' => false, 'error' => 'Could not add item to cart.' );
		}
		return array(
			'ok'         => true,
			'cart_count' => WC()->cart->get_cart_contents_count(),
			'cart_total' => wp_strip_all_tags( WC()->cart->get_cart_total() ),
		);
	}

	public static function verified_order_lookup( string $order_number, string $email ): ?array {
		if ( ! self::is_active() || ! function_exists( 'wc_get_order' ) ) {
			return null;
		}
		$order_id = absint( preg_replace( '/\D+/', '', $order_number ) );
		if ( $order_id <= 0 ) {
			return null;
		}
		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return null;
		}
		$billing_email = strtolower( (string) $order->get_billing_email() );
		if ( '' === $billing_email || ! hash_equals( $billing_email, strtolower( sanitize_email( $email ) ) ) ) {
			return null;
		}
		return array(
			'order_number' => $order->get_order_number(),
			'status'       => $order->get_status(),
			'total'        => (float) $order->get_total(),
			'currency'     => $order->get_currency(),
			'date_created' => $order->get_date_created() ? $order->get_date_created()->date( 'c' ) : '',
		);
	}
}
