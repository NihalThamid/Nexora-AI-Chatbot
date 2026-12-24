<?php
declare(strict_types=1);
$mode = isset( $attributes['mode'] ) ? sanitize_key( (string) $attributes['mode'] ) : 'inline';
echo '<div class="nexora-embed-slot" data-nexora-mode="' . esc_attr( $mode ) . '"></div>';
