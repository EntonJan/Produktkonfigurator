<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit; // Direkter Zugriff nicht erlaubt.
}

/**
 * Gerätedaten des Konfigurators: data/geraete.json.
 *
 * Quelle sind unsere Exportdateien (SelectLine, Weclapp-Umfang), erzeugt mit tools/geraete-import.py – NICHT mehr
 * der Onlineshop (Entscheidung 27.11.2026). Später liefert die Weclapp-Anbindung dieselbe Struktur.
 *
 * @return array Dekodierte Datei, leeres Array bei Fehler.
 */
function eps_get_device_data() {
	static $data = null;

	if ( null === $data ) {
		$file = EPS_PRODUKTKONFIGURATOR_PLUGIN_DIR . 'data/geraete.json';
		$data = is_readable( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : array(); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		if ( ! is_array( $data ) ) {
			$data = array();
		}
	}

	return $data;
}

/**
 * Echte EPS-Geräte aus den Exportdateien.
 *
 * @return EPS_Device[]
 */
function eps_get_source_devices() {
	static $devices = null;

	if ( null === $devices ) {
		$devices = array();
		$data    = eps_get_device_data();
		foreach ( (array) ( $data['devices'] ?? array() ) as $device_data ) {
			$devices[] = new EPS_Device( $device_data );
		}
	}

	return $devices;
}

/**
 * Stand der Gerätedaten (ISO-Datum/Zeit des Exports) für Anzeigen, '' wenn unbekannt.
 *
 * @return string
 */
function eps_get_devices_stand() {
	$data = eps_get_device_data();

	return isset( $data['stand'] ) ? (string) $data['stand'] : '';
}

/**
 * Herkunft der Gerätedaten für Anzeigen (z. B. „SelectLine-Export (Stammdaten-Export)“).
 *
 * @return string
 */
function eps_get_devices_source() {
	$data = eps_get_device_data();

	return isset( $data['source'] ) ? (string) $data['source'] : '';
}

/**
 * Alle Geräte für Konfigurator und Testseite: echte Geräte plus die drei bewusst ungültigen Testgeräte
 * (NT-9901, IND-9902, LG-9903), damit die Validierung sichtbar überprüfbar bleibt.
 *
 * @return EPS_Device[]
 */
function eps_get_devices() {
	return array_merge( eps_get_source_devices(), eps_get_mock_devices() );
}
