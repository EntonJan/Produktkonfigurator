<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit; // Direkter Zugriff nicht erlaubt.
}

/**
 * Liest data/shop-devices.json einmal pro Seitenaufruf (statischer Cache).
 *
 * @return array Dekodierte Datei, leeres Array bei Fehler.
 */
function eps_get_shop_data() {
	static $data = null;

	if ( null === $data ) {
		$file = EPS_PRODUKTKONFIGURATOR_PLUGIN_DIR . 'data/shop-devices.json';
		$data = is_readable( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : array(); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		if ( ! is_array( $data ) ) {
			$data = array();
		}
	}

	return $data;
}

/**
 * Echte Geräte aus dem EPS-Onlineshop (www.eps-germany.de/shop).
 *
 * Quelle: data/shop-devices.json, erzeugt mit tools/shop-import.py aus den
 * Shopdaten der EPS-Produktsuche. Später kommt dieselbe Struktur aus der
 * Weclapp-API.
 *
 * @return EPS_Device[]
 */
function eps_get_shop_devices() {
	static $devices = null;

	if ( null === $devices ) {
		$devices = array();
		$data    = eps_get_shop_data();
		foreach ( (array) ( $data['devices'] ?? array() ) as $device_data ) {
			$devices[] = new EPS_Device( $device_data );
		}
	}

	return $devices;
}

/**
 * Stand der Shopdaten (ISO-Datum/Zeit) für Anzeigen, '' wenn unbekannt.
 *
 * @return string
 */
function eps_get_shop_devices_stand() {
	$data = eps_get_shop_data();

	return isset( $data['stand'] ) ? (string) $data['stand'] : '';
}

/**
 * Alle Geräte für Konfigurator und Testseite: echte Shopgeräte plus die drei
 * bewusst ungültigen Testgeräte (NT-9901, IND-9902, LG-9903), damit die
 * Validierung sichtbar überprüfbar bleibt.
 *
 * @return EPS_Device[]
 */
function eps_get_devices() {
	return array_merge( eps_get_shop_devices(), eps_get_mock_devices() );
}
