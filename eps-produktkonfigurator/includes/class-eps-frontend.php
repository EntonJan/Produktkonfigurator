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
 * die die Oberfläche braucht. Alles darin ist ohnehin öffentlich im Onlineshop sichtbar.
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

		return array(
			'stand'    => eps_get_shop_devices_stand(),
			'registry' => $registry,
			'optionen' => $optionen,
			'geraete'  => $geraete,
		);
	}
}
