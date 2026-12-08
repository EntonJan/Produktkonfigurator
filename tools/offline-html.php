<?php
/**
 * Offline-Version des Produktkonfigurators: EINE HTML-Datei mit Oberfläche, Filtern, Schnellsuche, Anfragekorb und
 * allen gültigen Geräten – zum Weitergeben an Kollegen ohne WordPress/Docker (Doppelklick, läuft im Browser).
 *
 * Unterschiede zur WordPress-Version:
 *   - Daten stecken in der Datei (Stand = geraete.json beim Erzeugen), kein REST-Abruf.
 *   - „Anfrage senden“ öffnet stattdessen eine fertige E-Mail im Mailprogramm (mailto:) an ANFRAGE_EMPFAENGER.
 *   - Nur für den internen Gebrauch: enthält interne Angaben (z. B. vorgeschlagene Artikelnummern).
 *
 * Aufruf (im Repo-Hauptordner, PHP 7.4+ – z. B. im Docker-Container):
 *   php tools/offline-html.php [empfaenger@eps-germany.de]
 * Ausgabe: dist/EPS-Produktkonfigurator_offline.html
 */

define( 'ABSPATH', __DIR__ . '/' );
$plugin = dirname( __DIR__ ) . '/eps-produktkonfigurator/';
define( 'EPS_PRODUKTKONFIGURATOR_PLUGIN_DIR', $plugin );
foreach ( array( 'filters-config', 'options-catalog', 'class-eps-device', 'class-eps-filter', 'mock-devices', 'data-devices', 'class-eps-anfrage', 'class-eps-frontend' ) as $datei ) {
	require $plugin . 'includes/' . $datei . '.php';
}

$empfaenger = $argv[1] ?? 'jandean.enkelmann@eps-germany.de';
$daten      = EPS_Frontend::daten();
// Testgeräte (NT-9901 …) sind ungültig und fallen ohnehin heraus; Anfrage geht an den Offline-Shim.
$daten['anfrage']['api']         = 'offline:anfrage';
$daten['anfrage']['datenschutz'] = '';

$js = function ( $name ) use ( $plugin ) {
	return file_get_contents( $plugin . 'assets/js/' . $name );
};
$konfigurator = $js( 'eps-konfigurator.js' );

// Texte, die offline etwas anderes bedeuten (Mail wird nur vorbereitet, nicht gesendet).
$ersetzen = array(
	"send: 'Anfrage senden',"   => "send: 'E-Mail erstellen',",
	"sending: 'Wird gesendet …'," => "sending: 'E-Mail wird geöffnet …',",
	"thanks: 'Vielen Dank! Ihre Anfrage {nr} ist bei uns eingegangen. Wir melden uns schnellstmöglich bei Ihnen.',"
		=> "thanks: 'Die Anfrage wurde als E-Mail in Ihrem Mailprogramm geöffnet. Bitte dort prüfen und auf „Senden“ klicken.',",
	"send: 'Send request',"     => "send: 'Create e-mail',",
	"sending: 'Sending …',"     => "sending: 'Opening e-mail …',",
	"thanks: 'Thank you! We have received your request {nr} and will get back to you as soon as possible.',"
		=> "thanks: 'The request has been opened as an e-mail in your mail program. Please check it and click „Send“.',",
);
foreach ( $ersetzen as $alt => $neu ) {
	if ( 1 !== substr_count( $konfigurator, $alt ) ) {
		fwrite( STDERR, "Text nicht gefunden (eps-konfigurator.js geändert?): $alt\n" );
		exit( 1 );
	}
	$konfigurator = str_replace( $alt, $neu, $konfigurator );
}

$json = json_encode( $daten, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
$json = str_replace( '</', '<\/', $json ); // sicher im <script>-Block

$shim = <<<'JS'
( function () {
	var daten = document.getElementById( 'eps-offline-daten' ).textContent;
	var EMPFAENGER = document.getElementById( 'eps-offline-daten' ).getAttribute( 'data-empfaenger' );
	var geraete = null;
	function antwort( obj ) {
		return Promise.resolve( new Response( typeof obj === 'string' ? obj : JSON.stringify( obj ), { status: 200, headers: { 'Content-Type': 'application/json' } } ) );
	}
	function mailtext( d ) {
		if ( ! geraete ) {
			geraete = {};
			JSON.parse( daten ).geraete.forEach( function ( g ) { geraete[ g.sku ] = g; } );
		}
		var en = d.sprache === 'en', z = [], k = d.kunde || {};
		z.push( en ? 'Request from the EPS product configurator (offline version)' : 'Anfrage aus dem EPS-Produktkonfigurator (Offline-Version)' );
		z.push( '' );
		[ [ 'firma', 'Firma' ], [ 'rechtsform', 'Rechtsform' ], [ 'anrede', 'Anrede' ], [ 'vorname', 'Vorname' ], [ 'nachname', 'Nachname' ],
			[ 'email', 'E-Mail' ], [ 'telefon', 'Telefon' ], [ 'strasse', 'Straße' ], [ 'plz', 'PLZ' ], [ 'ort', 'Ort' ], [ 'land', 'Land' ],
			[ 'ust_id', 'USt-IdNr.' ] ].forEach( function ( f ) {
			if ( k[ f[ 0 ] ] ) { z.push( f[ 1 ] + ': ' + k[ f[ 0 ] ] ); }
		} );
		if ( d.positionen && d.positionen.length ) {
			z.push( '' );
			d.positionen.forEach( function ( p, i ) {
				var g = geraete[ p.bestellnummer ] || {};
				z.push( 'Position ' + ( i + 1 ) + ': ' + p.bestellnummer + ' · ' + ( ( en ? g.name_en : g.name_de ) || '' ) + ' · Menge ' + p.menge );
			} );
		}
		if ( d.wunschtermin ) { z.push( '', 'Wunschtermin: ' + d.wunschtermin ); }
		var s = d.suche || {};
		if ( s.geraetetyp || s.text || ( s.filter && Object.keys( s.filter ).length ) ) {
			z.push( '' );
			if ( s.geraetetyp ) { z.push( 'Gerätetyp: ' + ( { ac_dc: 'AC/DC', e_load: 'Elektronische Last', ac_ac: 'AC/AC', dc_dc: 'DC/DC', dc_ac: 'DC/AC', charger: 'Ladegerät' }[ s.geraetetyp ] || s.geraetetyp ) ); }
			if ( s.text ) { z.push( 'Suche: ' + s.text ); }
			Object.keys( s.filter || {} ).forEach( function ( key ) {
				var v = s.filter[ key ];
				z.push( 'Filter ' + key + ': ' + ( Array.isArray( v ) ? v.join( ', ' ) : v ) );
			} );
		}
		if ( d.nachricht ) { z.push( '', 'Nachricht:', d.nachricht ); }
		return z.join( '\r\n' );
	}
	var original = window.fetch ? window.fetch.bind( window ) : null;
	window.fetch = function ( url, opt ) {
		if ( url === 'offline:daten' ) {
			return antwort( daten );
		}
		if ( url === 'offline:anfrage' ) {
			var d = JSON.parse( ( opt && opt.body ) || '{}' ), en = d.sprache === 'en', fehler = {};
			if ( ! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test( ( d.kunde && d.kunde.email ) || '' ) ) {
				fehler.email = en ? 'Please enter a valid e-mail address.' : 'Bitte eine gültige E-Mail-Adresse angeben.';
			}
			if ( ! ( d.positionen && d.positionen.length ) && ! String( d.nachricht || '' ).trim() ) {
				fehler.nachricht = en ? 'Please select a product or describe your request.' : 'Bitte einen Artikel auswählen oder Ihre Anfrage beschreiben.';
			}
			if ( ! d.datenschutz ) {
				fehler.datenschutz = en ? 'Please accept the privacy policy.' : 'Bitte der Datenschutzerklärung zustimmen.';
			}
			if ( Object.keys( fehler ).length ) {
				return antwort( { ok: false, fehler: fehler } );
			}
			var k = d.kunde || {};
			var betreff = 'EPS-Anfrage' + ( k.firma ? ' – ' + k.firma : '' ) + ( d.positionen && d.positionen.length ? ' – ' + d.positionen.length + ' Position(en)' : '' );
			window.location.href = 'mailto:' + EMPFAENGER + '?subject=' + encodeURIComponent( betreff ) + '&body=' + encodeURIComponent( mailtext( d ) );
			return antwort( { ok: true, anfrage_nr: '' } );
		}
		return original ? original( url, opt ) : Promise.reject( new Error( 'offline' ) );
	};
} )();
JS;

$css   = file_get_contents( $plugin . 'assets/css/eps-konfigurator.css' );
$stand = $daten['stand'] ? date( 'd.m.Y', strtotime( $daten['stand'] ) ) : '';
$html  = '<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>EPS-Produktkonfigurator (offline, Datenstand ' . $stand . ')</title>
<style>
body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; background: #f5f6f8; color: #1d2327; }
.eps-offline-hinweis { max-width: 1200px; margin: 0 auto 16px; font-size: 13px; color: #50575e; }
' . $css . '
</style>
</head>
<body>
<p class="eps-offline-hinweis">Offline-Version · nur für den internen Gebrauch · Datenstand ' . $stand . ' · Anfragen werden als E-Mail an ' . htmlspecialchars( $empfaenger ) . ' vorbereitet.</p>
<div class="eps-konfigurator" data-api="offline:daten" data-sprache="de"><noscript>Bitte JavaScript aktivieren.</noscript></div>
<script type="application/json" id="eps-offline-daten" data-empfaenger="' . htmlspecialchars( $empfaenger ) . '">' . $json . '</script>
<script>' . $shim . '</script>
<script>' . $js( 'eps-filter.js' ) . '</script>
<script>' . $js( 'eps-quick-search.js' ) . '</script>
<script>' . $konfigurator . '</script>
</body>
</html>
';

$ziel = dirname( __DIR__ ) . '/dist/EPS-Produktkonfigurator_offline.html';
@mkdir( dirname( $ziel ), 0777, true );
file_put_contents( $ziel, $html );
printf( "%s: %d Geräte, %.1f MB, Empfänger %s\n", $ziel, count( $daten['geraete'] ), strlen( $html ) / 1048576, $empfaenger );
