<?php
/**
 * Filterlogik ohne WordPress: EPS_Filter::by_registry() (cover/within, applies_to, fehlendes Attribut,
 * Options-Suche, Mehrfachauswahl) und EPS_Filter::detect_conflict().
 * Aufruf: php tests/filter.test.php
 */
define( 'ABSPATH', __DIR__ . '/' );
define( 'EPS_PRODUKTKONFIGURATOR_PLUGIN_DIR', __DIR__ . '/../eps-produktkonfigurator/' );
require __DIR__ . '/../eps-produktkonfigurator/includes/filters-config.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/class-eps-device.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/class-eps-filter.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/mock-devices.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/data-devices.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/options-catalog.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/class-eps-anfrage.php';
require __DIR__ . '/../eps-produktkonfigurator/includes/class-eps-frontend.php';

$fehler = 0;
$ok     = function ( $bedingung, $name ) use ( &$fehler ) {
	echo ( $bedingung ? 'ok   ' : 'FEHLER ' ) . $name . "\n";
	if ( ! $bedingung ) {
		$fehler++;
	}
};

// Testgeräte (TEST-…), gültig nach der Shop-Regel power_rule = max.
$geraet = function ( $sku, $typ, array $attr ) {
	return new EPS_Device(
		array(
			'sku'         => $sku,
			'device_type' => $typ,
			'voltage_max' => $attr['output_voltage'][1] ?? 0,
			'current_max' => $attr['output_current'] ?? 0,
			'power_max'   => $attr['output_power'] ?? 0,
			'attributes'  => $attr,
			'meta'        => array( 'power_rule' => 'max', 'channels' => 1 ),
		)
	);
};
$g = array(
	$geraet( 'TEST-A', 'ac_dc', array( 'output_voltage' => array( 0, 60 ), 'output_current' => 100, 'output_power' => 3000, 'operating_modes' => array( 'cv', 'cc' ), 'option_numbers' => array( 1, 8 ) ) ),
	$geraet( 'TEST-B', 'ac_dc', array( 'output_voltage' => array( 0, 30 ), 'output_current' => 50, 'output_power' => 1500, 'operating_modes' => array( 'cv' ) ) ),
	$geraet( 'TEST-L', 'e_load', array( 'output_voltage' => array( 0, 80 ), 'output_current' => 200, 'output_power' => 6000, 'resistance_range' => array( 0.1, 100 ) ) ),
);
$cfg = eps_get_filters_config();
$f   = function ( $typ, $aktiv ) use ( $g, $cfg ) {
	return array_map(
		function ( $d ) {
			return $d->sku;
		},
		EPS_Filter::by_registry( $g, $cfg, $typ, $aktiv )
	);
};

$ok( array( 'TEST-A', 'TEST-L' ) === $f( '', array( 'output_voltage' => array( 'from' => 10, 'to' => 50 ) ) ), 'cover: Gerät muss den ganzen Bereich abdecken' );
$ok( array( 'TEST-A' ) === $f( '', array( 'output_current' => array( 'from' => 60, 'to' => 120 ) ) ), 'within: Einzelwert im Bereich' );
$ok( array( 'TEST-A', 'TEST-B' ) === $f( 'ac_dc', array() ), 'Gerätetyp als Hart-Filter' );
$ok( array( 'TEST-A', 'TEST-B', 'TEST-L' ) === $f( '', array( 'resistance_range' => array( 'from' => 1, 'to' => 10 ) ) ), 'applies_to: Widerstand gilt nur für E-Lasten, schließt andere nicht aus' );
$ok( array( 'TEST-A', 'TEST-B' ) === $f( '', array( 'operating_modes' => array( 'values' => array( 'cv' ) ) ) ), 'Mehrfachauswahl: ein Wert' );
$ok( array( 'TEST-A' ) === $f( '', array( 'operating_modes' => array( 'values' => array( 'cv', 'cc' ) ) ) ), 'Mehrfachauswahl: UND-Verknüpfung' );
$ok( array() === $f( 'e_load', array( 'operating_modes' => array( 'values' => array( 'cv' ) ) ) ), 'Mehrfachauswahl: fehlendes Attribut schließt aus' );
$ok( array( 'TEST-A' ) === $f( '', array( 'option_numbers' => array( 'numbers' => array( 1, 8 ) ) ) ), 'Options-Suche: UND, exakt' );
$ok( array() === $f( '', array( 'option_numbers' => array( 'numbers' => array( 999 ) ) ) ), 'Options-Suche: katalogfremde Nummer ergibt 0 Treffer' );

$ok( null === EPS_Filter::detect_conflict( 1000.0, 1000.0, 60.0, 60.0, 30000.0, 30000.0 ), 'Konflikt: Autoranging (weniger als U × I) ist erlaubt' );
$ok( null === EPS_Filter::detect_conflict( 10.0, 10.0, 48.0, 48.0, 520.0, 520.0 ), 'Konflikt: bis +10 % über U × I erlaubt' );
$ok( null !== EPS_Filter::detect_conflict( 10.0, 10.0, 48.0, 48.0, 650.0, 650.0 ), 'Konflikt: mehr als U × I + 10 % wird gemeldet' );
$ok( null === EPS_Filter::detect_conflict( 10.0, 20.0, 48.0, 48.0, 650.0, 650.0 ), 'Konflikt: nur bei exakten Werten' );

// Testgeräte bleiben ungültig und tauchen nie in Ergebnissen auf.
$mock = eps_get_mock_devices();
$ok( 3 === count( $mock ) && ! array_filter( $mock, function ( $d ) {
	return $d->is_valid();
} ), 'NT-9901, IND-9902, LG-9903 bleiben ungültig' );
$ok( array() === EPS_Filter::by_registry( $mock, $cfg, '', array() ), 'Ungültige Geräte nie im Ergebnis' );

// Gerätedaten (SelectLine-Export) und Optionskatalog
$quelle = eps_get_source_devices();
$ok( count( $quelle ) >= 1000 && '' !== eps_get_devices_stand(), 'Gerätedaten geladen, Stand vorhanden' );
$typen = array_count_values( array_map( function ( $d ) {
	return $d->device_type;
}, $quelle ) );
$ok( 6 === count( $typen ) && ! empty( $typen['dc_dc'] ) && ! empty( $typen['charger'] ), 'Alle 6 Gerätetypen haben Geräte (auch DC/DC und Ladegeräte)' );
$ok( count( array_filter( $quelle, function ( $d ) {
	return $d->is_valid();
} ) ) > 0.95 * count( $quelle ), 'Über 95 % der Geräte sind gültig (Rest = Datenfehler in SelectLine)' );
$katalog = eps_get_options_catalog();
$ok( range( 1, 69 ) === array_keys( $katalog ), 'Optionskatalog 1 bis 69 lückenlos' );
$ok( array( 'ac_ac' => array( 804069 ) ) === $katalog[69]['articles'], 'Option 69 SC-Schnittstelle = 804069' );
$zweisprachig = true;
foreach ( $cfg as $def ) {
	$zweisprachig = $zweisprachig && '' !== ( $def['label_de'] ?? '' ) && '' !== ( $def['label_en'] ?? '' );
	foreach ( $def['options'] ?? array() as $o ) {
		$zweisprachig = $zweisprachig && '' !== $o['label_de'] && '' !== $o['label_en'];
	}
}
$ok( $zweisprachig, 'Alle Filter und Optionen mit label_de/label_en' );

// Frontend-Daten (REST eps/v1/konfigurator): nur gültige Geräte, beide Sprachen, nur freigegebene meta-Felder
$daten = EPS_Frontend::daten();
$ok( count( $daten['geraete'] ) === count( array_filter( eps_get_devices(), function ( $d ) {
	return $d->is_valid();
} ) ), 'Frontend: nur gültige Geräte' );
$ok( ! array_filter( $daten['geraete'], function ( $g ) {
	return in_array( $g['sku'], array( 'NT-9901', 'IND-9902', 'LG-9903' ), true );
} ), 'Frontend: keine Testgeräte' );
$ok( 6 === count( $daten['registry']['device_type']['options'] ) && '' !== $daten['registry']['output_voltage']['label_en'], 'Frontend: Registry mit Gerätetypen und EN-Labels' );
$ok( 69 === count( $daten['optionen'] ), 'Frontend: Optionskatalog 69' );
$meta = (array) $daten['geraete'][0]['meta'];
$ok( isset( $meta['pdf_url'] ) && ! isset( $meta['texts'] ) && ! isset( $meta['source'] ), 'Frontend: meta ohne interne Felder' );

// Anfrage aus dem Frontend: nur bekannte Bestellnummern, Name aus den Gerätedaten, Filter nur mit Registry-Keys
function sanitize_text_field( $s ) { return trim( strip_tags( (string) $s ) ); }
function sanitize_textarea_field( $s ) { return trim( strip_tags( (string) $s ) ); }
$gueltig = array_values( array_filter( eps_get_source_devices(), function ( $d ) {
	return $d->is_valid();
} ) )[0];
$a = EPS_Frontend::anfrage_aus_eingabe(
	array(
		'positionen' => array( array( 'bestellnummer' => $gueltig->sku, 'menge' => 2 ), array( 'bestellnummer' => 'GIBTSNICHT', 'menge' => 1 ), array( 'bestellnummer' => 'NT-9901' ) ),
		'kunde'      => array( 'email' => 'test@example.com', 'firma' => '<b>TEST</b> GmbH', 'unbekannt' => 'x' ),
		'suche'      => array( 'text' => '48V 20A', 'geraetetyp' => 'ac_dc', 'filter' => array( 'output_voltage' => '0-60 V', 'quatsch' => 1, 'operating_modes' => array( 'cv' ) ) ),
		'datenschutz' => true,
	),
	'de'
);
$ok( 1 === count( $a['positionen'] ) && $gueltig->name_de === $a['positionen'][0]['name'] && 2 === $a['positionen'][0]['menge'], 'Frontend-Anfrage: nur gültige, bekannte Geräte' );
$ok( 'TEST GmbH' === $a['kunde']['firma'] && ! isset( $a['kunde']['unbekannt'] ), 'Frontend-Anfrage: Kundenfelder bereinigt' );
$ok( array( 'operating_modes', 'output_voltage' ) === array_keys( array_intersect_key( $a['suche']['filter'], array_flip( array( 'output_voltage', 'operating_modes' ) ) ) ) || 2 === count( $a['suche']['filter'] ), 'Frontend-Anfrage: unbekannte Filter verworfen' );
$ok( 'produktkonfigurator' === $a['quelle'] && array() === EPS_Anfrage::pruefen( $a ), 'Frontend-Anfrage: Quelle Konfigurator, gültig' );
$ohne = EPS_Frontend::anfrage_aus_eingabe( array( 'kunde' => array( 'email' => 'a@b.de' ), 'nachricht' => 'Bitte Beratung', 'datenschutz' => true ), 'en' );
$ok( 'anfrageformular' === $ohne['quelle'] && 'en' === $ohne['sprache'], 'Frontend-Anfrage ohne Gerät: Quelle Anfrageformular' );

echo $fehler ? "\n$fehler FEHLER\n" : "\nAlle Prüfungen bestanden.\n";
exit( $fehler ? 1 : 0 );
