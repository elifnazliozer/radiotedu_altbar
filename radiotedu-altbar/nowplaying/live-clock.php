<?php
/**
 * Improves the answer of radiotedu-core's stations/{id}/live, through the filter it offers (radiotedu_station_live_payload).
 * radiotedu-core itself is not changed. Names differ from the separate Now Playing plugin, so that either can be switched on while the other is.
 *
 * 1. Reading the song from the stream fails now and then, and the answer then has no song. The last one is kept for a moment.
 * 2. radiotedu-core takes the moment it first saw a song for its start. The change really happened somewhere between the
 *    last sight of the song before and the first sight of this one: a quarter of that time is taken off, and one second more.
 *    That second comes from listening to 15 changes on four stations (30 December 2026): a song is heard half a second before
 *    its title comes, and without it the lyrics were 1.2 seconds late on average, up to 3.6, and never as much too early.
 *    The more often anyone asks, the closer it gets. If nobody was asking, the start is unknown, and track_start_known says so.
 * 3. radiotedu-core keeps each answer for a few seconds. One of them once got stuck in the database for months, and with it the
 *    question that catches the next song. An answer that old is thrown away before it is given again.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const RADIOTEDU_AB_KEEP    = 30; // seconds a song survives empty answers
const RADIOTEDU_AB_STUCK   = 60; // seconds after which a kept answer (meant for 2 to 5) must be stuck
const RADIOTEDU_AB_MAX_GAP = 16; // seconds between two sights beyond which the start counts as unknown

/**
 * @param array|null $state   What is remembered about the station, null at first.
 * @param array      $payload The answer radiotedu-core is about to give.
 * @param int        $now     Current time.
 * @return array { state to remember, answer to give }
 */
function radiotedu_ab_live_clock( $state, array $payload, $now ) {
	$track   = trim( (string) ( isset( $payload['track'] ) ? $payload['track'] : '' ) );
	$artist  = trim( (string) ( isset( $payload['artist'] ) ? $payload['artist'] : '' ) );
	$checked = isset( $payload['checked_at'] ) ? (int) strtotime( (string) $payload['checked_at'] ) : 0;
	$checked = $checked > 0 ? min( $checked, $now ) : $now;
	$key     = md5( strtolower( $artist . "\n" . $track ) );

	if ( '' === $track ) {
		if ( ! $state || $now - $state['seen'] > RADIOTEDU_AB_KEEP ) {
			return array( $state, $payload );
		}
	} elseif ( $state && $state['key'] === $key ) {
		$state['seen'] = max( $state['seen'], $checked );
	} elseif ( $state && ( $checked < $state['seen'] || ( $state['before'] === $key && $checked - $state['since'] < RADIOTEDU_AB_KEEP ) ) ) {
		$track = ''; // a slow request that still saw the song before: answer with the current one
	} else {
		$first = min( $now, $checked + 1 );
		$gap   = $state ? max( 0, $first - $state['seen'] ) : PHP_INT_MAX;
		$known = $gap <= RADIOTEDU_AB_MAX_GAP;
		$state = array(
			'key'     => $key,
			'before'  => $state ? $state['key'] : '',
			'since'   => $checked,
			'seen'    => $checked,
			'started' => $known ? $first - 1 - (int) round( $gap / 4 ) : $first,
			'known'   => $known,
			'song'    => array(),
		);
	}

	foreach ( array( 'track', 'artist', 'artwork_url', 'purchase' ) as $field ) {
		$given = isset( $payload[ $field ] ) ? $payload[ $field ] : null;
		if ( '' === $track ) {
			$payload[ $field ] = isset( $state['song'][ $field ] ) ? $state['song'][ $field ] : $given;
		} elseif ( is_array( $given ) ? array_filter( $given ) : $given ) {
			$state['song'][ $field ] = $given;
		}
	}
	if ( '' === $track ) {
		$payload['online'] = true;
	}
	$payload['track_started_at']  = gmdate( 'Y-m-d\TH:i:s+00:00', $state['started'] );
	$payload['track_start_known'] = $state['known'];
	return array( $state, $payload );
}

add_filter(
	'radiotedu_station_live_payload',
	function ( $payload ) {
		// Without these two radiotedu-core does not look for a song at all, so an empty answer means nothing.
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( ! is_array( $payload ) || empty( $payload['station_id'] ) || ( empty( $_GET['player'] ) && empty( $_GET['clock'] ) ) ) {
			return $payload;
		}
		$name  = 'rt_np_clock_' . md5( (string) $payload['station_id'] );
		$state = get_transient( $name );
		list( $state, $payload ) = radiotedu_ab_live_clock( is_array( $state ) ? $state : null, $payload, time() );
		if ( $state ) {
			set_transient( $name, $state, 12 * HOUR_IN_SECONDS );
		}
		return $payload;
	}
);

add_filter(
	'rest_pre_dispatch',
	function ( $result, $server, $request ) {
		if ( ! preg_match( '#^/radiotedu/v1/stations/([^/]+)/live/?$#', (string) $request->get_route(), $found ) ) {
			return $result;
		}
		// The names radiotedu-core gives them (station_live in class-radiotedu-rest.php).
		$suffix = $request->get_param( 'player' ) ? '_player' : ( $request->get_param( 'clock' ) ? '_clock' : '' );
		$name   = 'rt_live_' . md5( rawurldecode( $found[1] ) ) . $suffix;
		$kept   = get_transient( $name );
		if ( is_array( $kept ) && isset( $kept['checked_at'] ) && time() - (int) strtotime( (string) $kept['checked_at'] ) > RADIOTEDU_AB_STUCK ) {
			delete_transient( $name );
		}
		return $result;
	},
	10,
	3
);
