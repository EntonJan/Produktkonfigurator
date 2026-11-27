/**
 * EPS Filterlogik – reines JavaScript ohne DOM, gleiche Regeln wie
 * EPS_Filter::by_registry() in PHP (includes/class-eps-filter.php).
 * Läuft im Browser (window.EPSFilter) und in Node (tests/filter.test.js).
 *
 * Aktive Filter haben dieselbe Form wie in PHP:
 *   slider       { from: Zahl, to: Zahl }   match "cover" | "within"
 *   dropdown     { value: 'key' }
 *   boolean      true
 *   text         { numbers: [Zahl, …] }     Options-Suche, UND
 *   multiselect  { values: ['key', …] }     UND
 *
 * Regeln: nur gültige Geräte; Gerätetyp ist Hart-Filter; ein Filter, der
 * laut applies_to nicht für den Gerätetyp gilt, wird ignoriert; fehlt einem
 * Gerät das Attribut eines aktiven, zutreffenden Filters, fällt es raus.
 */
( function ( root, factory ) {
	var api = factory();
	if ( typeof module === 'object' && module.exports ) {
		module.exports = api;
	} else {
		root.EPSFilter = api;
	}
}( typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	function appliesTo( def, device ) {
		return ! def.applies_to || ! def.applies_to.length || -1 !== def.applies_to.indexOf( device.device_type );
	}

	function hasValue( device, key ) {
		var v = device.attributes ? device.attributes[ key ] : undefined;
		return v !== null && v !== undefined;
	}

	function contains( list, wanted ) {
		list = Array.isArray( list ) ? list : [];
		return wanted.every( function ( w ) {
			return -1 !== list.indexOf( w );
		} );
	}

	/** Passt der Attributwert eines Geräts zu einem aktiven Filter? */
	function matches( def, value, state ) {
		if ( value === null || value === undefined ) {
			return false;
		}
		switch ( def.type ) {
			case 'slider':
				if ( 'cover' === def.match ) {
					return Array.isArray( value ) && value.length === 2 && value[ 0 ] <= state.from && value[ 1 ] >= state.to;
				}
				return value >= state.from && value <= state.to;
			case 'dropdown':
				return Array.isArray( value ) ? -1 !== value.indexOf( state.value ) : value === state.value;
			case 'boolean':
				return true === value;
			case 'text':
				return contains( value, state.numbers );
			case 'multiselect':
				return contains( value, state.values );
			default:
				return true; // unbekannter Typ: kein Ausschluss
		}
	}

	/** Gerät gegen alle aktiven Filter (außer excludeKey) prüfen. */
	function deviceMatches( device, registry, active, excludeKey ) {
		return Object.keys( active ).every( function ( key ) {
			var def = registry[ key ];
			if ( key === excludeKey || ! def || 'entry' === def.type ) {
				return true;
			}
			if ( ! appliesTo( def, device ) ) {
				return true;
			}
			return matches( def, device.attributes ? device.attributes[ key ] : undefined, active[ key ] );
		} );
	}

	/**
	 * @param {Array}  devices   Geräte wie von EPS_Device (sku, device_type, is_valid, attributes, …)
	 * @param {Object} registry  Filter-Registry (key → {type, match, applies_to, …})
	 * @param {string} type      Gerätetyp-Key oder '' für alle
	 * @param {Object} active    aktive Filter, key → Zustand (siehe oben)
	 * @param {string} [excludeKey] diesen Filter nicht anwenden (für Zähler/Spannen)
	 */
	function filterDevices( devices, registry, type, active, excludeKey ) {
		return ( devices || [] ).filter( function ( d ) {
			return d.is_valid !== false && ( ! type || d.device_type === type ) &&
				deviceMatches( d, registry, active || {}, excludeKey );
		} );
	}

	/** Kleinster und größter Wert eines Slider-Attributs, null ohne Daten. */
	function extent( def, key, devices ) {
		var min = Infinity;
		var max = -Infinity;
		devices.forEach( function ( d ) {
			if ( ! hasValue( d, key ) ) {
				return;
			}
			var v = d.attributes[ key ];
			var lo = 'cover' === def.match ? v[ 0 ] : v;
			var hi = 'cover' === def.match ? v[ 1 ] : v;
			min = Math.min( min, lo );
			max = Math.max( max, hi );
		} );
		return min === Infinity ? null : { min: min, max: max };
	}

	/** "3, 6  7" → [3, 6, 7] (wie die Options-Suche in PHP). */
	function parseNumberList( raw ) {
		var out = [];
		String( raw || '' ).trim().split( /[\s,;]+/ ).forEach( function ( p ) {
			if ( '' === p || ! /^\d+$/.test( p ) ) {
				return;
			}
			var n = parseInt( p, 10 );
			if ( -1 === out.indexOf( n ) ) {
				out.push( n );
			}
		} );
		return out;
	}

	return {
		appliesTo: appliesTo,
		hasValue: hasValue,
		matches: matches,
		filterDevices: filterDevices,
		extent: extent,
		parseNumberList: parseNumberList
	};
} ) );
