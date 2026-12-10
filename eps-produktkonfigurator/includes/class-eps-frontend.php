<?php
/**
 * Kunden-Frontend des Produktkonfigurators.
 *
 * Einbinden mit dem Shortcode [eps_konfigurator] (optional sprache="de" oder "en"; ohne Angabe nach
 * Seitensprache). Ablauf: Gerätetyp als erste Frage (6 Kacheln) → passende Filter + Trefferliste,
 * dazu die V/A/W-Schnellsuche im Kundenmodus. Oberfläche: assets/js/eps-konfigurator.js,
 * Filterlogik: assets/js/eps-filter.js (gleiche Regeln wie EPS_Filter).
 *
 * Daten kommen über den REST-Endpunkt /wp-json/eps/v1/konfigurator: nur gültige Geräte und nur die Felder,
 * die die Oberfläche braucht (keine Preise, keine Lieferanten).
 *
 * @package EPS_Produktkonfigurator
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class EPS_Frontend {

	const SHORTCODE = 'eps_konfigurator';
	const REST_NS   = 'eps/v1';

	/** Meta-Felder, die Schnellsuche und Trefferliste brauchen (Rest bleibt intern). */
	const META_FELDER = array( 'power_rule', 'channels', 'ac', 'u_fixed', 'u_ranges', 'parallel', 'parallel_max', 'series', 'derived_from_name', 'f_fixed', 'f_ranges', 'f_option', 'water', 'pdf_url', 'shop_url' );

	public function __construct() {
		add_shortcode( self::SHORTCODE, array( $this, 'render_shortcode' ) );
		add_action( 'rest_api_init', array( $this, 'register_rest_route' ) );
		add_action( 'wp_enqueue_scripts', array( $this, 'register_assets' ) );
	}

	public function register_rest_route() {
		register_rest_route(
			self::REST_NS,
			'/anfrage',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'rest_anfrage' ),
				'permission_callback' => '__return_true', // öffentliches Formular; Schutz: Honeypot, Zeitsperre, Rate-Limit
			)
		);
		register_rest_route(
			self::REST_NS,
			'/konfigurator',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'rest_daten' ),
				'permission_callback' => '__return_true', // öffentliche Produktdaten
			)
		);
	}

	public function register_assets() {
		$version = function ( $rel ) {
			$pfad = EPS_PRODUKTKONFIGURATOR_PLUGIN_DIR . $rel;
			return file_exists( $pfad ) ? (string) filemtime( $pfad ) : EPS_PRODUKTKONFIGURATOR_VERSION;
		};
		$url = EPS_PRODUKTKONFIGURATOR_PLUGIN_URL;
		wp_register_script( 'eps-filter', $url . 'assets/js/eps-filter.js', array(), $version( 'assets/js/eps-filter.js' ), true );
		wp_register_script( 'eps-quick-search', $url . 'assets/js/eps-quick-search.js', array(), $version( 'assets/js/eps-quick-search.js' ), true );
		wp_register_script( 'eps-konfigurator', $url . 'assets/js/eps-konfigurator.js', array( 'eps-filter', 'eps-quick-search' ), $version( 'assets/js/eps-konfigurator.js' ), true );
		wp_register_style( 'eps-konfigurator', $url . 'assets/css/eps-konfigurator.css', array(), $version( 'assets/css/eps-konfigurator.css' ) );
	}

	/**
	 * Shortcode-Ausgabe: nur ein Container, den das Skript füllt (ohne JavaScript ein Hinweis).
	 *
	 * @param array|string $atts Shortcode-Attribute.
	 * @return string HTML.
	 */
	public function render_shortcode( $atts ) {
		$atts    = shortcode_atts( array( 'sprache' => '' ), (array) $atts, self::SHORTCODE );
		$sprache = in_array( $atts['sprache'], array( 'de', 'en' ), true )
			? $atts['sprache']
			: ( 0 === strpos( determine_locale(), 'en' ) ? 'en' : 'de' );

		if ( ! wp_script_is( 'eps-konfigurator', 'registered' ) ) {
			$this->register_assets();
		}
		wp_enqueue_script( 'eps-konfigurator' );
		wp_enqueue_style( 'eps-konfigurator' );

		$keine_js = 'en' === $sprache
			? 'Please enable JavaScript to use the product configurator.'
			: 'Bitte JavaScript aktivieren, um den Produktkonfigurator zu nutzen.';

		return sprintf(
			'<div class="eps-konfigurator" data-api="%1$s" data-sprache="%2$s"><noscript>%3$s</noscript></div>',
			esc_url( rest_url( self::REST_NS . '/konfigurator' ) ),
			esc_attr( $sprache ),
			esc_html( $keine_js )
		);
	}

	/**
	 * REST-Antwort: Registry (beide Sprachen), Optionskatalog, gültige Geräte, Stand der Daten.
	 *
	 * @return WP_REST_Response
	 */
	public function rest_daten() {
		$antwort = rest_ensure_response( self::daten() );
		$antwort->header( 'Cache-Control', 'public, max-age=300' );
		return $antwort;
	}

	/** Höchstens so viele Anfragen je IP und Stunde. */
	const ANFRAGEN_PRO_STUNDE = 5;

	/** Mindestzeit zwischen Anzeigen des Formulars und Absenden (Sekunden) – Bots sind schneller. */
	const MINDESTZEIT = 3;

	/**
	 * REST: Anfrage aus dem Anfragekorb / „Mit Beratung fortfahren“ annehmen und als EPS-Anfrage (Format 1) mailen.
	 *
	 * @param WP_REST_Request $request Anfrage.
	 * @return WP_REST_Response
	 */
	public function rest_anfrage( $request ) {
		$p       = (array) $request->get_json_params();
		$sprache = 'en' === ( $p['sprache'] ?? '' ) ? 'en' : 'de';
		$en      = 'en' === $sprache;

		// Spamschutz: verstecktes Feld muss leer bleiben, Formular nicht in Sekundenbruchteilen ausgefüllt.
		if ( '' !== trim( (string) ( $p['website'] ?? '' ) ) || ( time() - (int) ( $p['t'] ?? 0 ) ) < self::MINDESTZEIT ) {
			return new WP_REST_Response( array( 'ok' => false, 'fehler' => array( 'spam' => $en ? 'Please try again in a moment.' : 'Bitte versuchen Sie es gleich noch einmal.' ) ), 400 );
		}
		$ip_key = 'eps_anfrage_' . md5( (string) ( $_SERVER['REMOTE_ADDR'] ?? '' ) . wp_salt() ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		$anzahl = (int) get_transient( $ip_key );
		if ( $anzahl >= self::ANFRAGEN_PRO_STUNDE ) {
			return new WP_REST_Response( array( 'ok' => false, 'fehler' => array( 'limit' => $en ? 'Too many requests – please try again later or write to us by e-mail.' : 'Zu viele Anfragen – bitte später erneut versuchen oder uns per E-Mail schreiben.' ) ), 429 );
		}

		$anfrage = self::anfrage_aus_eingabe( $p, $sprache );
		$fehler  = EPS_Anfrage::pruefen( $anfrage, $sprache );
		if ( $fehler ) {
			return new WP_REST_Response( array( 'ok' => false, 'fehler' => $fehler ), 400 );
		}

		set_transient( $ip_key, $anzahl + 1, HOUR_IN_SECONDS );
		if ( ! EPS_Anfrage::senden( $anfrage ) ) {
			$postfach = apply_filters( 'eps_anfrage_empfaenger', get_option( 'eps_anfrage_empfaenger', get_option( 'admin_email' ) ) );
			return new WP_REST_Response(
				array(
					'ok'     => false,
					'fehler' => array( 'senden' => ( $en ? 'Your request could not be sent. Please write to us directly: ' : 'Die Anfrage konnte nicht versendet werden. Bitte schreiben Sie uns direkt: ' ) . $postfach ),
				),
				500
			);
		}
		return new WP_REST_Response( array( 'ok' => true, 'anfrage_nr' => $anfrage['anfrage_nr'] ), 200 );
	}

	/**
	 * Eingabe des Formulars → EPS-Anfrage. Positionen nur mit bekannten Bestellnummern (Name kommt aus den Gerätedaten,
	 * nicht vom Browser), Filter nur mit Registry-Schlüsseln.
	 *
	 * @param array  $p       JSON-Eingabe.
	 * @param string $sprache de|en.
	 * @return array Vollständige Anfrage (EPS_Anfrage::erstellen).
	 */
	public static function anfrage_aus_eingabe( array $p, $sprache ) {
		$geraete = array();
		foreach ( eps_get_devices() as $device ) {
			if ( $device->is_valid() ) {
				$geraete[ $device->sku ] = $device;
			}
		}
		$positionen = array();
		foreach ( array_slice( (array) ( $p['positionen'] ?? array() ), 0, 50 ) as $pos ) {
			$nr = (string) ( $pos['bestellnummer'] ?? '' );
			if ( isset( $geraete[ $nr ] ) ) {
				$positionen[] = array(
					'bestellnummer' => $nr,
					'name'          => 'en' === $sprache ? $geraete[ $nr ]->name_en : $geraete[ $nr ]->name_de,
					'menge'         => min( 999, max( 1, (int) ( $pos['menge'] ?? 1 ) ) ),
				);
			}
		}
		$kunde = array();
		foreach ( array_keys( EPS_Anfrage::KUNDENFELDER ) as $feld ) {
			$kunde[ $feld ] = substr( sanitize_text_field( (string) ( $p['kunde'][ $feld ] ?? '' ) ), 0, 200 );
		}
		$registry = eps_get_filters_config();
		$filter   = array();
		foreach ( (array) ( $p['suche']['filter'] ?? array() ) as $key => $wert ) {
			if ( ! isset( $registry[ $key ] ) ) {
				continue;
			}
			if ( is_array( $wert ) ) {
				$filter[ $key ] = array_values( array_map( 'sanitize_text_field', array_map( 'strval', array_slice( $wert, 0, 20 ) ) ) );
			} elseif ( is_bool( $wert ) ) {
				$filter[ $key ] = $wert;
			} else {
				$filter[ $key ] = substr( sanitize_text_field( (string) $wert ), 0, 60 );
			}
		}
		$typ = (string) ( $p['suche']['geraetetyp'] ?? '' );
		return EPS_Anfrage::erstellen(
			array(
				'quelle'       => $positionen ? 'produktkonfigurator' : 'anfrageformular',
				'sprache'      => $sprache,
				'kunde'        => $kunde,
				'positionen'   => $positionen,
				'suche'        => array(
					'text'       => mb_substr( sanitize_text_field( (string) ( $p['suche']['text'] ?? '' ) ), 0, 200, 'UTF-8' ), // nach Zeichen, nicht Bytes
					'geraetetyp' => isset( $registry['device_type']['options'][ $typ ] ) ? $typ : '',
					'filter'     => $filter,
				),
				'wunschtermin' => substr( sanitize_text_field( (string) ( $p['wunschtermin'] ?? '' ) ), 0, 60 ),
				'nachricht'    => substr( sanitize_textarea_field( (string) ( $p['nachricht'] ?? '' ) ), 0, 5000 ),
				'datenschutz'  => ! empty( $p['datenschutz'] ),
			)
		);
	}

	/**
	 * Daten für die Oberfläche (ohne WordPress testbar).
	 *
	 * @return array
	 */
	public static function daten() {
		$registry = array();
		foreach ( eps_get_filters_config() as $key => $def ) {
			$eintrag = array(
				'type'       => $def['type'],
				'label_de'   => $def['label_de'],
				'label_en'   => $def['label_en'],
				'unit'       => $def['unit'] ?? '',
				'match'      => $def['match'] ?? null,
				'applies_to' => array_values( $def['applies_to'] ?? array() ),
				'options'    => array(),
			);
			foreach ( $def['options'] ?? array() as $option_key => $option ) {
				$eintrag['options'][] = array(
					'key'      => (string) $option_key,
					'label_de' => $option['label_de'],
					'label_en' => $option['label_en'],
				);
			}
			$registry[ $key ] = $eintrag;
		}

		$optionen = array();
		foreach ( eps_get_options_catalog() as $nr => $option ) {
			$optionen[ (string) $nr ] = array(
				'label_de' => $option['label_de'],
				'label_en' => $option['label_en'],
			);
		}

		$geraete = array();
		foreach ( eps_get_devices() as $device ) {
			if ( ! $device->is_valid() ) {
				continue;
			}
			$geraete[] = array(
				'sku'         => $device->sku,
				'name_de'     => $device->name_de,
				'name_en'     => $device->name_en,
				'device_type' => $device->device_type,
				'is_valid'    => true,
				'attributes'  => (object) $device->attributes,
				'meta'        => (object) array_intersect_key( $device->meta, array_flip( self::META_FELDER ) ),
			);
		}

		$felder = array();
		foreach ( EPS_Anfrage::KUNDENFELDER as $feld => $titel ) {
			$felder[] = array(
				'key'      => $feld,
				'label_de' => $titel,
				'label_en' => EPS_Anfrage::KUNDENFELDER_EN[ $feld ],
			);
		}

		return array(
			'anfrage'  => array(
				'api'         => function_exists( 'rest_url' ) ? rest_url( self::REST_NS . '/anfrage' ) : '',
				'felder'      => $felder,
				'datenschutz' => function_exists( 'get_privacy_policy_url' ) ? get_privacy_policy_url() : '',
			),
			'stand'    => eps_get_devices_stand(),
			'registry' => $registry,
			'optionen' => $optionen,
			'geraete'  => $geraete,
		);
	}
}
