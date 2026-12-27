<?php
/**
 * Plugin Name:       RadioTEDU Altbar
 * Description:       Alttaki oynatıcı çubuğunu yeniden düzenler: solda kapak, şarkı, beğen ve market; tam ortada oynat ile önceki/sonraki istasyon; sağda ses, kalite, istasyon listesi mini oynatıcı ve "şimdi çalıyor". RadioTEDU Now Playing ile Mini Player bu eklentinin içindedir. Temaya dokunmaz; devre dışı bırakınca tamamen kalkar.
 * Version:           0.3.5
 * Requires at least: 5.0
 * Requires PHP:      7.0
 * Author:            RadioTEDU
 * License:           GPL-2.0-or-later
 * Text Domain:       radiotedu-altbar
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// The separate Now Playing plugin, if it is still active, goes first: the copy in here then stays out of its way.
add_action(
	'plugins_loaded',
	function () {
		if ( function_exists( 'radiotedu_np_live_clock' ) ) {
			return;
		}
		require_once __DIR__ . '/nowplaying/live-clock.php';

		// Must be registered before the theme's own back-button handler, hence in the head (see __rtNpBack in the script).
		add_action(
			'wp_head',
			function () {
				echo '<script data-no-optimize="1" data-no-defer="1" data-cfasync="false" data-wpfc-render="false">window.__rtNpEarly=true;addEventListener("popstate",function(e){window.__rtNpBack&&window.__rtNpBack(e)});</script>' . "\n";
			},
			1
		);
	}
);

add_action(
	'wp_enqueue_scripts',
	function () {
		$version = function ( $file ) {
			return (string) filemtime( __DIR__ . '/' . $file );
		};
		// Load after the theme's player script when it is registered (handle of assets/js/app.js).
		$deps = wp_script_is( 'radiotedu-app', 'registered' ) ? array( 'radiotedu-app' ) : array();

		wp_enqueue_style( 'radiotedu-altbar', plugins_url( 'radiotedu-altbar.css', __FILE__ ), array(), $version( 'radiotedu-altbar.css' ) );
		wp_enqueue_script( 'radiotedu-altbar-song', plugins_url( 'radiotedu-altbar-song.js', __FILE__ ), $deps, $version( 'radiotedu-altbar-song.js' ), true );
		wp_enqueue_script( 'radiotedu-altbar', plugins_url( 'radiotedu-altbar.js', __FILE__ ), array_merge( $deps, array( 'radiotedu-altbar-song' ) ), $version( 'radiotedu-altbar.js' ), true );

		if ( ! wp_script_is( 'radiotedu-nowplaying', 'enqueued' ) ) {
			wp_enqueue_script(
				'radiotedu-nowplaying',
				plugins_url( 'nowplaying/radiotedu-nowplaying.js', __FILE__ ),
				array_merge( $deps, array( 'radiotedu-altbar' ) ),
				$version( 'nowplaying/radiotedu-nowplaying.js' ),
				true
			);
		}

		// The mini player in the bar's own look, in place of the one from the separate plugin, should that still be active.
		wp_dequeue_script( 'radiotedu-miniplayer' );
		wp_enqueue_script(
			'radiotedu-altbar-miniplayer',
			plugins_url( 'miniplayer/radiotedu-miniplayer.js', __FILE__ ),
			array_merge( $deps, array( 'radiotedu-altbar' ) ),
			$version( 'miniplayer/radiotedu-miniplayer.js' ),
			true
		);
	},
	30
);
