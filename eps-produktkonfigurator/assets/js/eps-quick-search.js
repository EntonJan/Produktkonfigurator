/**
 * EPS Schnellsuche – Kundenanfrage als Freitext („Stromquelle 0-30V 1kA 30kW“)
 * → passende Geräte, sortiert nach Eignung.
 *
 * Reine Logik ohne DOM: läuft im Browser (window.EPSQuickSearch) und in Node
 * (module.exports, für tests/quick-search.test.js). Gleiche Regeln wie die
 * interne EPS-Produktsuche (Windows-Programm im Datenblatt-Converter-Repo):
 *
 *  exact          – Gerät reicht und kein Wert liegt über der Obergrenze
 *                   (Wunsch +20 %, aufgerundet: bis 100 in der 1-2-5-Reihe,
 *                   darüber in 250er-Schritten – wie die Konfigurator-Filter)
 *  larger         – Gerät reicht, ist aber größer
 *  autoranging    – ohne Leistungsangabe: U und I reichen einzeln, aber P < U × I
 *                   (leistungsgeführter Ausgang, z. B. EA) – Hinweis mit dem
 *                   tatsächlichen Arbeitspunkt
 *  parallel/series – reicht erst mit n Geräten (nur wenn laut Daten möglich)
 *  slightly_below – höchstens 10 % zu klein (nur intern)
 *
 * Im Kundenmodus (internal: false) werden parallel/series zu „system“
 * (Systemlösung auf Anfrage) und „slightly_below“ entfällt.
 *
 * Gerät = { sku, name_de, name_en, device_type, is_valid, attributes, meta }
 * wie von EPS_Device / data-devices.php geliefert.
 */
( function ( root, factory ) {
	var api = factory();
	if ( typeof module === 'object' && module.exports ) {
		module.exports = api;
	} else {
		root.EPSQuickSearch = api;
	}
}( typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	var ORDER = { exact: 0, larger: 1, autoranging: 1, parallel: 2, series: 3, system: 2, slightly_below: 4 };
	var MAX_UNITS = 10;          // ohne Angabe in den Daten höchstens 10 Geräte parallel/in Reihe
	var SLIGHTLY = 0.9;          // „knapp darunter“: mindestens 90 % des Bedarfs
	var AC_TOLERANCE = 0.1;      // feste AC-Spannung: ±10 %
	var OVERSIZED = 3;           // ab dreifacher Reserve Hinweis „stark überdimensioniert“
	var PREFIX = { k: 1e3, K: 1e3, M: 1e6, m: 1e-3 };
	var AC_OUTPUT = [ 'ac_ac', 'dc_ac' ];

	var FORM_FACTORS = [
		[ /19\s*(?:"|”|“|''|zoll|inch|-zoll)|(^|[^a-z0-9])rack([^a-z]|$)|einschub|(^|[^a-z0-9])\d\s*he([^a-z]|$)|(^|[^a-z0-9])\du([^a-z]|$)/, 'rack_19' ],
		[ /tischger|desktop|tischgeh/, 'desktop' ],
		[ /schrank|cabinet/, 'cabinet' ],
		[ /einbau|built-?in|chassis/, 'built_in' ],
		[ /hutschiene|din.?rail/, 'din_rail' ],
		[ /(^|[^a-z])tower([^a-z]|$)/, 'tower' ]
	];

	var TOKEN = /(^|[^\w.,])(\d+(?:[.,]\d+)?)\s*(?:(?:-|–|bis|to|\.\.\.?|…)\s*(\d+(?:[.,]\d+)?)\s*)?([kKMm]?)(VA|V|A|W)(AC|DC|ac|dc|rms|eff)?(?![a-zA-Z])/g;

	/**
	 * Zahl aus dem Freitext. Komma = Dezimaltrenner („1,5 kW“). Ein Punkt mit
	 * genau drei Ziffern danach ist ein Tausenderpunkt („1.500 W“ = 1500 W),
	 * außer bei führender 0 („0.500 V“ = 0,5 V).
	 */
	function num( s ) {
		s = String( s );
		if ( /^[1-9]\d{0,2}(\.\d{3})+$/.test( s ) ) {
			return parseFloat( s.replace( /\./g, '' ) );
		}
		return parseFloat( s.replace( ',', '.' ) );
	}

	/** Wunsch + 20 %, aufgerundet (1-2-5-Reihe bis 100, darüber 250er-Schritte). */
	function upperLimit( wish ) {
		if ( ! ( wish > 0 ) ) {
			return 0;
		}
		var z = wish * 1.2;
		if ( z > 100 ) {
			return Math.ceil( Math.round( z * 1e9 ) / 1e9 / 250 ) * 250;
		}
		var exp = Math.floor( Math.log10( z ) );
		var bases = [ 1, 2, 5, 10 ];
		for ( var b = 0; b < bases.length; b++ ) {
			var cand = bases[ b ] * Math.pow( 10, exp );
			if ( cand >= z - 1e-12 ) {
				return Math.round( cand * 1e12 ) / 1e12;
			}
		}
		return Math.pow( 10, exp + 1 );
	}

	/**
	 * Freitext lesen. Liefert Zahlen in Grundeinheiten und erkannte Hinweise.
	 *
	 * @param {string} text
	 * @return {{text:string, voltage:?number, current:?number, power:?number,
	 *           deviceType:string, load:boolean, source:boolean, output:string}}
	 */
	function parseQuery( text ) {
		var q = { text: String( text || '' ), voltage: null, current: null, power: null,
			deviceType: '', load: false, source: false, output: '',
			formFactor: '', bidirectional: false, regeneration: false, water: false, frequencies: [],
			simultaneous: false };
		var m;
		TOKEN.lastIndex = 0;
		while ( ( m = TOKEN.exec( q.text ) ) !== null ) {
			var value = num( m[ 3 ] || m[ 2 ] ) * ( PREFIX[ m[ 4 ] ] || 1 );
			var unit = m[ 5 ];
			var kind = ( m[ 6 ] || '' ).toUpperCase();
			if ( unit === 'V' ) {
				q.voltage = value;
				if ( kind === 'AC' || kind === 'DC' ) {
					q.output = kind;
				}
			} else if ( unit === 'A' ) {
				q.current = value;
			} else {
				q.power = value;
			}
		}
		var t = q.text.toLowerCase();
		if ( /(^|[^a-zäöü])(e-?last|elektronische last|last|senke|sink|e-?load|electronic load|load)([^a-zäöü]|$)/.test( t ) ) {
			q.deviceType = 'e_load';
			q.load = true;
		} else {
			var types = { 'ac/ac': 'ac_ac', 'ac/dc': 'ac_dc', 'dc/ac': 'dc_ac', 'dc/dc': 'dc_dc' };
			Object.keys( types ).forEach( function ( k ) {
				if ( ! q.deviceType && t.indexOf( k ) !== -1 ) {
					q.deviceType = types[ k ];
				}
			} );
			if ( /ladeger(ä|ae)t|(^|[^a-zäöü])lader?([^a-zäöü]|$)|charger/.test( t ) ) {
				q.deviceType = 'charger';
			}
			if ( /wechselrichter|inverter/.test( t ) ) {
				q.deviceType = 'dc_ac';
			}
			if ( /frequenzwandler|frequency converter/.test( t ) ) {
				q.deviceType = 'ac_ac';
			}
		}
		if ( /quelle|netzger|netzteil|stromversorgung|source|power supply/.test( t ) ) {
			q.source = true;
		}
		parseFeatures( q, t );
		return q;
	}

	/**
	 * „U und I gleichzeitig“ (kein Autoranging) – bewusst eng gefasst, ein „gleichzeitig“ irgendwo im Text reicht
	 * nicht. Gleiches Muster wie _GLEICHZEITIG in der EPS-Produktsuche (suche.py).
	 */
	var SIMULTANEOUS = new RegExp( [
		'(?:spannung|\\bu|strom|\\bi)\\s*(?:und|&|/|\\+)\\s*(?:strom|\\bi|spannung|\\bu)\\b\\s*(?:[^\\s,.;:]+\\s+){0,2}gleichzeitig',
		'gleichzeitig\\s+(?:[^\\s,.;:]+\\s+){0,2}(?:spannung|\\bu|strom|\\bi)\\s*(?:und|&|/|\\+)\\s*(?:strom|\\bi|spannung|\\bu)\\b',
		'(?:voltage|current)\\s+and\\s+(?:current|voltage)\\s+(?:[^\\s,.;:]+\\s+){0,2}(?:at the same time|simultaneously)',
		'simultaneous(?:ly)?\\s+(?:full\\s+)?(?:voltage|current)\\s+and\\s+(?:current|voltage)',
		'\\d\\s*[mk]?(?:v|a)\\b\\s*(?:und|&|/|\\+|and)\\s*(?:\\d+(?:[.,]\\d+)?\\s*[-–]\\s*)?\\d+(?:[.,]\\d+)?\\s*[mk]?(?:a|v)\\b\\s*' +
			'(?:[^\\s,.;:]+\\s+){0,2}(?:gleichzeitig|at the same time|simultaneously)',
		'\\b(?:kein|keine|ohne|no|without)\\s+auto-?ranging'
	].join( '|' ), 'g' );

	/** Treffer von SIMULTANEOUS, aber nicht verneint („nicht gleichzeitig“) und nicht als Wahl („mit oder ohne“). */
	function simultaneousIn( t ) {
		var m;
		SIMULTANEOUS.lastIndex = 0;
		while ( ( m = SIMULTANEOUS.exec( t ) ) !== null ) {
			var before = t.slice( Math.max( 0, m.index - 12 ), m.index );
			if ( ! /(^|[^a-zäöüß])(nicht|not)([^a-zäöüß]|$)/.test( m[ 0 ] ) &&
				! /(^|[^a-zäöüß])(nicht|not|oder|or)\s+$/.test( before ) ) {
				return true;
			}
		}
		return false;
	}

	/** Zusatzkriterien: Bauform, bidirektional, Netzrückspeisung, Wasserkühlung, Ausgangsfrequenz. */
	function parseFeatures( q, t ) {
		for ( var f = 0; f < FORM_FACTORS.length; f++ ) {
			if ( FORM_FACTORS[ f ][ 0 ].test( t ) ) {
				q.formFactor = FORM_FACTORS[ f ][ 1 ];
				break;
			}
		}
		q.bidirectional = /bi-?direktional|bidirectional/.test( t );
		q.regeneration = /rückspeis|ruckspeis|regenerativ|regenerative|energy recovery/.test( t );
		q.water = /wassergek(ü|ue)hlt|wasserk(ü|ue)hlung|water.?cool|(^|[^a-z])wc([^a-z]|$)/.test( t );
		q.simultaneous = simultaneousIn( t );
		var hz = /(\d+(?:[.,]\d+)?)\s*hz(?![a-z])/g;
		var m;
		while ( ( m = hz.exec( t ) ) !== null ) {
			var v = num( m[ 1 ] );
			if ( q.frequencies.indexOf( v ) === -1 ) {
				q.frequencies.push( v );
			}
		}
		q.frequencies.sort( function ( a, b ) {
			return a - b;
		} );
		if ( q.frequencies.length && ! q.output && ! q.deviceType ) {
			q.output = 'AC'; // eine Ausgangsfrequenz gibt es nur bei AC-Ausgängen
		}
	}

	/**
	 * Bedarf an Leistung: die angegebene Leistung; nur ohne Angabe U × I.
	 * Liegt die Angabe unter U × I, ist ein Autoranging-Gerät gemeint
	 * (z. B. 60 V / 1000 A / 30 kW) – U_max und I_max nicht gleichzeitig.
	 */
	function powerNeeded( q ) {
		if ( q.power ) {
			return q.power;
		}
		return ( q.voltage && q.current ) ? q.voltage * q.current : null;
	}

	function isEmpty( q ) {
		return ! ( q.voltage || q.current || q.power );
	}

	// ------------------------------------------------------------------ Gerätewerte

	function attr( d, key ) {
		return d.attributes && Object.prototype.hasOwnProperty.call( d.attributes, key ) ? d.attributes[ key ] : null;
	}

	function meta( d ) {
		return d.meta || {};
	}

	function deviceValues( d ) {
		var u = attr( d, 'output_voltage' );
		return {
			umin: Array.isArray( u ) ? u[ 0 ] : ( u === null ? null : u ),
			umax: Array.isArray( u ) ? u[ 1 ] : ( u === null ? null : u ),
			imax: attr( d, 'output_current' ),
			pmax: attr( d, 'output_power' )
		};
	}

	function isAc( d ) {
		return meta( d ).ac === true || AC_OUTPUT.indexOf( d.device_type ) !== -1;
	}

	function canSink( d ) {
		return d.device_type === 'e_load' || attr( d, 'bidirectional' ) === true;
	}

	function typeMatches( d, q ) {
		if ( q.load ) {
			return canSink( d );
		}
		if ( q.deviceType ) {
			return d.device_type === q.deviceType;
		}
		if ( q.source && d.device_type === 'e_load' ) {
			return false;
		}
		if ( q.output === 'AC' ) {
			return isAc( d );
		}
		if ( q.output === 'DC' ) {
			return ! isAc( d );
		}
		return true;
	}

	function acVoltageMatches( d, u ) {
		var m = meta( d );
		var ranges = m.u_ranges || [];
		for ( var r = 0; r < ranges.length; r++ ) {
			if ( ranges[ r ][ 0 ] - 1e-9 <= u && u <= ranges[ r ][ 1 ] + 1e-9 ) {
				return true;
			}
		}
		var fixed = m.u_fixed || [];
		for ( var f = 0; f < fixed.length; f++ ) {
			if ( Math.abs( fixed[ f ] - u ) <= AC_TOLERANCE * u ) {
				return true;
			}
		}
		return false;
	}

	// ------------------------------------------------------------------ Bewertung

	/**
	 * Zusatzkriterien prüfen. null = passt nicht; sonst Liste von Hinweisen
	 * (feature_unknown:… = in den Daten nicht angegeben, feature_option:… = nur als Option).
	 */
	function featureNotes( d, q ) {
		var notes = [];
		var m = meta( d );
		if ( q.formFactor ) {
			var ff = attr( d, 'form_factor' );
			if ( ! ff ) {
				notes.push( 'feature_unknown:form_factor' );
			} else if ( ff !== q.formFactor ) {
				return null;
			}
		}
		if ( q.bidirectional && attr( d, 'bidirectional' ) !== true ) {
			return null;
		}
		if ( q.regeneration && attr( d, 'mains_regeneration' ) !== true ) {
			return null;
		}
		if ( q.water ) {
			if ( m.water === 'option' ) {
				notes.push( 'feature_option:water' );
			} else if ( m.water !== 'ja' ) {
				return null;
			}
		}
		var fixed = m.f_fixed || [];
		var ranges = m.f_ranges || [];
		var option = m.f_option || [];
		for ( var k = 0; k < q.frequencies.length; k++ ) {
			var f = q.frequencies[ k ];
			var inRange = ranges.some( function ( r ) {
				return r[ 0 ] <= f && f <= r[ 1 ];
			} );
			if ( fixed.indexOf( f ) !== -1 || inRange ) {
				continue;
			}
			if ( option.indexOf( f ) !== -1 ) {
				notes.push( 'feature_option:frequency:' + f );
			} else if ( ! ( fixed.length || ranges.length || option.length ) ) {
				notes.push( 'feature_unknown:frequency' );
			} else {
				return null;
			}
		}
		return notes;
	}

	/**
	 * Bewertet ein Gerät. null = passt nicht.
	 *
	 * @param {Object} d   Gerät
	 * @param {Object} q   Ergebnis von parseQuery()
	 * @param {Object=} opts { maxUnits: number }
	 * @return {?{device:Object, category:string, units:number, reserve:Object, notes:string[]}}
	 */
	function evaluate( d, q, opts ) {
		opts = opts || {};
		if ( d.is_valid === false || isEmpty( q ) || ! typeMatches( d, q ) ) {
			return null;
		}
		var features = featureNotes( d, q );
		if ( features === null ) {
			return null;
		}
		var v = deviceValues( d );
		var u = q.voltage;
		var i = q.current;
		var p = powerNeeded( q );
		if ( ( u && v.umax === null ) || ( i && v.imax === null ) || ( p && v.pmax === null ) ) {
			return null;
		}
		var m = meta( d );
		var acFixed = !! ( u && isAc( d ) && ( ( m.u_fixed || [] ).length || ( m.u_ranges || [] ).length ) );
		var fu = null;
		if ( acFixed ) {
			if ( ! acVoltageMatches( d, u ) ) {
				return null;
			}
			fu = 1;
		} else if ( u ) {
			fu = v.umax / u;
		}
		var fi = i ? v.imax / i : null;
		var fp = p ? v.pmax / p : null;

		function result( category, units, note ) {
			var reserve = {};
			if ( fu !== null ) {
				reserve.U = fu * ( category === 'series' ? units : 1 );
			}
			if ( fi !== null ) {
				reserve.I = fi * ( category === 'parallel' ? units : 1 );
			}
			if ( fp !== null && category !== 'autoranging' ) { // P war nicht gefordert – nicht in die Reihung
				reserve.P = fp * units;
			}
			var notes = features.slice();
			if ( note ) {
				notes.push( note );
			}
			var big = Object.keys( reserve ).filter( function ( k ) {
				return reserve[ k ] >= OVERSIZED;
			} );
			if ( big.length ) {
				notes.push( 'oversized:' + big.join( ',' ) );
			}
			if ( m.derived_from_name ) {
				notes.push( 'derived:' + m.derived_from_name );
			}
			return { device: d, category: category, units: units, reserve: reserve, notes: notes };
		}

		function ok( f ) {
			return f === null || f >= 1;
		}

		if ( ok( fu ) && ok( fi ) && ok( fp ) ) {
			var exact = ( acFixed || ! u || v.umax <= upperLimit( u ) + 1e-9 ) &&
				( ! i || v.imax <= upperLimit( i ) + 1e-9 ) &&
				( ! p || v.pmax <= upperLimit( p ) + 1e-9 );
			return result( exact ? 'exact' : 'larger', 1 );
		}

		// Ohne Leistungsangabe ist U × I nur eine Annahme: leistungsgeführte Geräte (Autoranging) liefern U_max und
		// I_max nicht gleichzeitig. Reichen U und I einzeln, bleibt das Gerät ein Treffer – mit Arbeitspunkt-Hinweis.
		// Nur DC: AC-Quellen haben feste Stufen bzw. VA – dort bleibt U × I der Bedarf.
		if ( ! q.power && ! q.simultaneous && opts.autoranging !== false && ! isAc( d ) && u && i && fp !== null && fp < 1 && ok( fu ) && fi >= 1 ) {
			var floor1 = function ( x ) { // Maximalwerte abrunden, nie zu viel versprechen
				return Math.floor( x * 10 + 1e-9 ) / 10;
			};
			var iAtU = floor1( Math.min( v.imax, v.pmax / u ) );
			var uAtI = floor1( Math.min( v.umax, v.pmax / i ) );
			var ar = result( 'autoranging', 1, 'autoranging:' + v.pmax + ',' + iAtU + ',' + uAtI );
			ar.pShare = fp;
			return ar;
		}

		var limit = Math.min( m.parallel_max || opts.maxUnits || MAX_UNITS, opts.maxUnits || 64, 64 );
		var need;
		if ( ok( fu ) && m.parallel ) {
			need = Math.ceil( Math.max( fi !== null ? 1 / fi : 0, fp !== null ? 1 / fp : 0 ) - 1e-9 );
			if ( need <= limit ) {
				return result( 'parallel', need, m.parallel_max ? 'parallel_max:' + m.parallel_max : '' );
			}
		}
		if ( ok( fi ) && m.series && ! acFixed ) {
			need = Math.ceil( Math.max( fu !== null ? 1 / fu : 0, fp !== null ? 1 / fp : 0 ) - 1e-9 );
			if ( need <= Math.min( opts.maxUnits || MAX_UNITS, MAX_UNITS ) ) {
				return result( 'series', need );
			}
		}
		if ( [ fu, fi, fp ].every( function ( f ) {
			return f === null || f >= SLIGHTLY;
		} ) ) {
			var below = [];
			if ( fu !== null && fu < 1 ) {
				below.push( 'U' );
			}
			if ( fi !== null && fi < 1 ) {
				below.push( 'I' );
			}
			if ( fp !== null && fp < 1 ) {
				below.push( 'P' );
			}
			return result( 'slightly_below', 1, 'below:' + below.join( ',' ) );
		}
		return null;
	}

	function rank( r ) {
		var over = 0;
		var under = 0;
		Object.keys( r.reserve ).forEach( function ( k ) {
			var f = r.reserve[ k ];
			if ( f >= 1 ) {
				over += Math.log( f );
			} else if ( f > 0 ) {
				under -= Math.log( f );
			}
		} );
		return [ ORDER[ r.category ], r.units, under, over, -( r.pShare || 1 ) ]; // Autoranging: mehr Leistung zuerst
	}

	function compareRank( a, b ) {
		var ra = rank( a );
		var rb = rank( b );
		for ( var k = 0; k < ra.length; k++ ) {
			if ( ra[ k ] !== rb[ k ] ) {
				return ra[ k ] - rb[ k ];
			}
		}
		return 0;
	}

	/**
	 * Alle passenden Geräte, beste zuerst.
	 *
	 * @param {Object[]} devices
	 * @param {Object|string} query  parseQuery()-Ergebnis oder Freitext
	 * @param {Object=} opts { internal: boolean (Standard true), maxUnits: number,
	 *                        autoranging: boolean (Standard true; false = U und I gleichzeitig, P = U × I Pflicht) }
	 */
	function search( devices, query, opts ) {
		opts = opts || {};
		var internal = opts.internal !== false;
		var q = typeof query === 'string' ? parseQuery( query ) : query;
		var out = [];
		( devices || [] ).forEach( function ( d ) {
			var r = evaluate( d, q, opts );
			if ( ! r ) {
				return;
			}
			if ( ! internal ) {
				if ( r.category === 'slightly_below' ) {
					return;
				}
				if ( r.category === 'parallel' || r.category === 'series' ) {
					r.category = 'system';
				}
				r.notes = [];
			}
			out.push( r );
		} );
		return out.sort( compareRank );
	}

	/**
	 * Filterwerte für die normalen Konfigurator-Regler aus einer Anfrage:
	 * Spannung „cover“ (Gerät muss U abdecken), Strom/Leistung „within“
	 * [Wunsch, Obergrenze] – dieselbe +20-%-Regel wie die Schnellsuche.
	 */
	function toFilterValues( query, opts ) {
		var q = typeof query === 'string' ? parseQuery( query ) : query;
		var f = {};
		if ( q.deviceType ) {
			f.device_type = q.deviceType;
		}
		if ( q.voltage ) {
			f.output_voltage = { from: q.voltage, to: q.voltage };
		}
		if ( q.current ) {
			f.output_current = { from: q.current, to: upperLimit( q.current ) };
		}
		// Leistung nur, wenn angegeben – U × I würde leistungsgeführte Geräte (Autoranging) ausfiltern
		if ( q.power ) {
			f.output_power = { from: q.power, to: upperLimit( q.power ) };
		} else if ( q.voltage && q.current && ( q.simultaneous || ( opts && opts.autoranging === false ) ) ) {
			var ui = q.voltage * q.current; // U und I gleichzeitig verlangt → P = U × I
			f.output_power = { from: ui, to: upperLimit( ui ) };
		}
		return f;
	}

	return {
		parseQuery: parseQuery,
		powerNeeded: powerNeeded,
		upperLimit: upperLimit,
		evaluate: evaluate,
		search: search,
		toFilterValues: toFilterValues
	};
} ) );
