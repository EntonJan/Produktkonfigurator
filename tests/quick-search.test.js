/**
 * Tests der Schnellsuche gegen die echten Gerätedaten (data/geraete.json, SelectLine-Export).
 * Aufruf: node --test tests/
 */
'use strict';

const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const path = require( 'node:path' );

const QS = require( path.join( __dirname, '../eps-produktkonfigurator/assets/js/eps-quick-search.js' ) );
const data = require( path.join( __dirname, '../eps-produktkonfigurator/data/geraete.json' ) );

// Gleiche Gültigkeitsregel wie EPS_Device::is_valid() für Shopgeräte (power_rule "max").
function isValid( d ) {
	const u = d.voltage_max;
	const i = d.current_max;
	const p = d.power_max;
	if ( ! ( u > 0 && i > 0 && p > 0 ) ) {
		return true;
	}
	return p <= u * i * Math.max( 1, d.meta.channels ) * 1.1;
}

const devices = data.devices.map( ( d ) => Object.assign( { is_valid: isValid( d ) }, d ) );
const skus = ( r ) => r.map( ( x ) => x.device.sku );

test( 'Gerätedaten vollständig geladen', () => {
	assert.ok( data.count >= 1000, 'mindestens 1000 Geräte erwartet (Weclapp-Umfang)' );
	assert.equal( devices.length, data.count );
	// bekannte Datenfehler in SelectLine (P > U × I × Kanäle), z. B. 400351 BV45TS-FB: 450000 statt 45000 VA im Zahlenfeld
	assert.ok( devices.filter( ( d ) => ! d.is_valid ).length <= 20 );
} );

test( 'Anfrage lesen', () => {
	let q = QS.parseQuery( 'Stromquelle 0-30V 1kA 30kW' );
	assert.deepEqual( [ q.voltage, q.current, q.power, q.source, q.deviceType ], [ 30, 1000, 30000, true, '' ] );
	q = QS.parseQuery( 'E-Last 500V 100A' );
	assert.deepEqual( [ q.voltage, q.current, q.load, q.deviceType ], [ 500, 100, true, 'e_load' ] );
	assert.equal( QS.powerNeeded( q ), 50000 );
	q = QS.parseQuery( 'DC/DC 48VDC 20,5A 1,5 kW' );
	assert.deepEqual( [ q.voltage, q.current, q.power, q.deviceType, q.output ], [ 48, 20.5, 1500, 'dc_dc', 'DC' ] );
	assert.equal( QS.parseQuery( 'Wechselrichter 400V 6kVA' ).deviceType, 'dc_ac' );
	assert.equal( QS.parseQuery( 'Netzgerät 30 kVA' ).power, 30000 );
	assert.ok( QS.search( devices, 'irgendwas ohne Werte' ).length === 0 );
} );

test( 'Obergrenze wie Konfigurator (+20 %, 1-2-5 / 250er)', () => {
	assert.equal( QS.upperLimit( 30 ), 50 );
	assert.equal( QS.upperLimit( 4 ), 5 );
	assert.equal( QS.upperLimit( 1000 ), 1250 );
	assert.equal( QS.upperLimit( 30000 ), 36000 );
} );

test( 'Beispiel Stromquelle 0-30V 1kA 30kW', () => {
	const r = QS.search( devices, 'Stromquelle 0-30V 1kA 30kW' );
	assert.deepEqual( skus( r.slice( 0, 2 ) ), [ '202307', '200961' ] ); // HC 40030-1000-WC, HC 40030-1200-M
	assert.ok( r.slice( 0, 2 ).every( ( x ) => x.category === 'exact' ) );
	assert.equal( r[ 2 ].category, 'larger' );
	assert.ok( ! r.some( ( x ) => x.device.device_type === 'e_load' ), 'Quelle → keine reinen Lasten' );
	const par = r.find( ( x ) => x.device.sku === '200252' ); // E/PSI 10060-510 3U
	assert.equal( par.category, 'parallel' );
	assert.equal( par.units, 2 );
	// 200962 HC 40040-600-M: im Shop stand 240000 W, in SelectLine korrekt 24000 W → jetzt normaler Vorschlag
	assert.equal( r.find( ( x ) => x.device.sku === '200962' ).category, 'parallel' );
} );

test( 'Last zeigt E-Lasten und bidirektionale Geräte', () => {
	const r = QS.search( devices, 'E-Last 500V 100A' );
	assert.ok( r.length > 0 );
	assert.ok( r.every( ( x ) => x.device.device_type === 'e_load' || x.device.attributes.bidirectional === true ) );
	assert.ok( r.some( ( x ) => x.device.device_type === 'e_load' ) );
	assert.ok( r.some( ( x ) => x.device.attributes.bidirectional === true && x.device.device_type !== 'e_load' ) );
} );

test( 'AC-Festspannung muss passen', () => {
	const r = QS.search( devices, '230VAC 3kVA' );
	assert.ok( r.length > 0 );
	assert.ok( r.every( ( x ) => [ 'ac_ac', 'dc_ac' ].includes( x.device.device_type ) || x.device.meta.ac ) );
	assert.ok( r.some( ( x ) => x.device.sku === '400284' && x.category === 'exact' ) ); // FC 3000-UE 230 VAC
	assert.ok( ! r.some( ( x ) => x.device.sku === '400282' ), '115-V-Gerät passt nicht zu 230 V' );
	const inv = QS.search( devices, 'Wechselrichter 400V 6kVA' );
	assert.ok( inv.length > 0 && inv.every( ( x ) => x.device.device_type === 'dc_ac' ) );
	assert.ok( ! inv.some( ( x ) => x.device.sku.startsWith( '6000' ) ), 'CSI 230 V passt nicht zu 400 V' );
} );

test( 'Angegebene Leistung gilt (Autoranging)', () => {
	assert.equal( QS.powerNeeded( QS.parseQuery( '60V 1000A 30kW' ) ), 30000 );
	const r = QS.search( devices, 'Stromquelle 60V 1000A 30kW' );
	assert.equal( r[ 0 ].category, 'exact' );
	assert.ok( [ '200904', '200360', '202200', '200300', '202250' ].includes( r[ 0 ].device.sku ) );
} );

test( 'Kundenmodus: keine internen Kategorien', () => {
	const r = QS.search( devices, 'Stromquelle 0-30V 1kA 30kW', { internal: false } );
	assert.ok( r.every( ( x ) => [ 'exact', 'larger', 'system' ].includes( x.category ) ) );
	assert.ok( r.every( ( x ) => x.notes.length === 0 ) );
	assert.ok( r.some( ( x ) => x.category === 'system' ) );
} );

test( 'Max. Geräte parallel begrenzt Vorschläge', () => {
	const r = QS.search( devices, 'Stromquelle 60V 2000A', { maxUnits: 2 } );
	assert.ok( r.filter( ( x ) => x.category === 'parallel' ).every( ( x ) => x.units <= 2 ) );
} );

test( 'Filterwerte für die Regler', () => {
	assert.deepEqual( QS.toFilterValues( 'Stromquelle 0-30V 1kA 30kW' ), {
		output_voltage: { from: 30, to: 30 },
		output_current: { from: 1000, to: 1250 },
		output_power: { from: 30000, to: 36000 }
	} );
	assert.equal( QS.toFilterValues( 'E-Last 500V 100A' ).device_type, 'e_load' );
} );

test( 'Tausenderpunkt und Dezimalkomma', () => {
	assert.equal( QS.parseQuery( 'Netzteil 1.500 W 48V' ).power, 1500 );
	assert.equal( QS.parseQuery( '1.500W' ).power, 1500 );
	assert.equal( QS.parseQuery( '1,5 kW' ).power, 1500 );
	assert.equal( QS.parseQuery( '1.5 kW' ).power, 1500 );
	assert.equal( QS.parseQuery( '0.500 V' ).voltage, 0.5 );
	assert.equal( QS.parseQuery( '12.000 V' ).voltage, 12000 );
} );

test( 'Autoranging: Schalter aus bzw. „Spannung und Strom gleichzeitig“ → P = U × I Pflicht', () => {
	const ar = QS.search( devices, 'Netzgerät 80V 1000A' );
	assert.ok( ar.some( ( x ) => x.category === 'autoranging' ) );
	const aus = QS.search( devices, 'Netzgerät 80V 1000A', { autoranging: false } );
	assert.ok( aus.length > 0 && aus.every( ( x ) => x.category !== 'autoranging' ) );
	const text = QS.search( devices, 'Netzgerät 80V 1000A, Spannung und Strom gleichzeitig' );
	assert.deepEqual( text.map( ( x ) => x.category ), aus.map( ( x ) => x.category ) );
	assert.equal( QS.parseQuery( 'Bitte gleichzeitig Kalibrierung anbieten, 80V 1000A' ).simultaneous, false );
	assert.equal( QS.parseQuery( '80 V / 1000 A gleichzeitig' ).simultaneous, true );
	assert.equal( QS.parseQuery( 'voltage and current needed at the same time 80V 1000A' ).simultaneous, true );
	assert.equal( QS.parseQuery( '0-80 V und 0-1000 A gleichzeitig' ).simultaneous, true );
	for ( const t of [ 'Spannung und Strom bitte nicht gleichzeitig, 80V 1000A', 'mit oder ohne Autoranging, 80V 1000A',
		'voltage and current not at the same time 80V 1000A', 'techno autoranging 80V' ] ) {
		assert.equal( QS.parseQuery( t ).simultaneous, false, t );
	}
	// Filterwerte: Leistung nur bei Angabe oder wenn gleichzeitig verlangt
	assert.equal( QS.toFilterValues( '80V 1000A' ).output_power, undefined );
	assert.deepEqual( QS.toFilterValues( '80V 1000A', { autoranging: false } ).output_power, { from: 80000, to: 96000 } );
	assert.deepEqual( QS.toFilterValues( '80V 1000A kein Autoranging' ).output_power, { from: 80000, to: 96000 } );
} );
