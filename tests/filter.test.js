/**
 * Filterlogik im Browser (assets/js/eps-filter.js) – gleiche Fälle wie tests/filter.test.php.
 * Aufruf: node --test tests/
 */
'use strict';

const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const path = require( 'node:path' );

const F = require( path.join( __dirname, '../eps-produktkonfigurator/assets/js/eps-filter.js' ) );
const data = require( path.join( __dirname, '../eps-produktkonfigurator/data/geraete.json' ) );

// Auszug der Registry (gleiche Felder wie filters-config.php)
const registry = {
	device_type: { type: 'entry' },
	output_voltage: { type: 'slider', match: 'cover', applies_to: [] },
	output_current: { type: 'slider', match: 'within', applies_to: [] },
	resistance_range: { type: 'slider', match: 'cover', applies_to: [ 'e_load' ] },
	parallel_operation: { type: 'dropdown', applies_to: [] },
	bidirectional: { type: 'boolean', applies_to: [] },
	operating_modes: { type: 'multiselect', applies_to: [] },
	option_numbers: { type: 'text', applies_to: [] }
};
const g = ( sku, type, attributes, valid = true ) => ( { sku, device_type: type, is_valid: valid, attributes } );
const devices = [
	g( 'TEST-A', 'ac_dc', { output_voltage: [ 0, 60 ], output_current: 100, operating_modes: [ 'cv', 'cc' ], option_numbers: [ 1, 8 ], bidirectional: true } ),
	g( 'TEST-B', 'ac_dc', { output_voltage: [ 0, 30 ], output_current: 50, operating_modes: [ 'cv' ], bidirectional: false } ),
	g( 'TEST-L', 'e_load', { output_voltage: [ 0, 80 ], output_current: 200, resistance_range: [ 0.1, 100 ] } ),
	g( 'TEST-X', 'ac_dc', { output_voltage: [ 0, 60 ], output_current: 100 }, false )
];
const skus = ( type, active, ex ) => F.filterDevices( devices, registry, type, active, ex ).map( ( d ) => d.sku );

test( 'Spannung cover, Strom within', () => {
	assert.deepEqual( skus( '', { output_voltage: { from: 10, to: 50 } } ), [ 'TEST-A', 'TEST-L' ] );
	assert.deepEqual( skus( '', { output_current: { from: 60, to: 120 } } ), [ 'TEST-A' ] );
} );

test( 'Gerätetyp, ungültige Geräte, applies_to, fehlendes Attribut', () => {
	assert.deepEqual( skus( 'ac_dc', {} ), [ 'TEST-A', 'TEST-B' ] );
	assert.deepEqual( skus( '', { resistance_range: { from: 1, to: 10 } } ), [ 'TEST-A', 'TEST-B', 'TEST-L' ] );
	assert.deepEqual( skus( '', { operating_modes: { values: [ 'cv' ] } } ), [ 'TEST-A', 'TEST-B' ] );
} );

test( 'Mehrfachauswahl, Options-Suche und Boolean (UND)', () => {
	assert.deepEqual( skus( '', { operating_modes: { values: [ 'cv', 'cc' ] } } ), [ 'TEST-A' ] );
	assert.deepEqual( skus( '', { option_numbers: { numbers: [ 1, 8 ] } } ), [ 'TEST-A' ] );
	assert.deepEqual( skus( '', { option_numbers: { numbers: [ 999 ] } } ), [] );
	assert.deepEqual( skus( '', { bidirectional: true } ), [ 'TEST-A' ] );
} );

test( 'excludeKey und Spannen', () => {
	assert.deepEqual( skus( '', { bidirectional: true }, 'bidirectional' ), [ 'TEST-A', 'TEST-B', 'TEST-L' ] );
	assert.deepEqual( F.extent( registry.output_voltage, 'output_voltage', devices.slice( 0, 2 ) ), { min: 0, max: 60 } );
	assert.equal( F.extent( registry.resistance_range, 'resistance_range', devices.slice( 0, 2 ) ), null );
	assert.deepEqual( F.parseNumberList( '3, 6  7;3 x' ), [ 3, 6, 7 ] );
} );

test( 'Gerätedaten: meta.parallel passt zur Parallelschaltung, Dropdown mit Werteliste', () => {
	assert.ok( data.devices.every( ( d ) => d.meta.parallel === [ 'master_slave', 'standard' ].includes( d.attributes.parallel_operation ) ) );
	const freq = { type: 'dropdown', applies_to: [ 'ac_ac' ] };
	assert.equal( F.matches( freq, [ 'hz_50', 'hz_60' ], { value: 'hz_60' } ), true );
	assert.equal( F.matches( freq, [ 'hz_50', 'hz_60' ], { value: 'hz_400' } ), false );
	assert.ok( data.devices.some( ( d ) => d.device_type === 'dc_dc' ) && data.devices.some( ( d ) => d.device_type === 'charger' ) );
} );
