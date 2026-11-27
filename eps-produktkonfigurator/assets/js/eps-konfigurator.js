/**
 * Kunden-Oberfläche des Produktkonfigurators (Shortcode [eps_konfigurator]).
 *
 * Ablauf: Schnellsuche (V/A/W-Freitext, Kundenmodus) · Gerätetyp als erste Frage (6 Kacheln) ·
 * danach nur die Filter, die für diesen Gerätetyp gelten und Daten haben, plus Trefferliste.
 * Filterlogik: window.EPSFilter (eps-filter.js), Schnellsuche: window.EPSQuickSearch.
 *
 * Regeln (wie CLAUDE.md): Eingaben werden nie automatisch geändert – passt eine Auswahl nicht mehr,
 * erscheint „Keine Geräte für diese Kombination“. Filter aus der Schnellsuche nur auf Klick.
 * Alle Texte zweisprachig (DE/EN), Umschaltung oben rechts; Eingaben bleiben dabei erhalten.
 */
( function () {
	'use strict';

	var T = {
		de: {
			title: 'Produktkonfigurator',
			qsLabel: 'Schnellsuche',
			qsPlaceholder: 'z. B. Netzgerät 0-60 V 100 A 3 kW',
			qsHint: 'Spannung, Strom und/oder Leistung mit Einheit eingeben (V, A, W, kW).',
			qsNone: 'Keine Werte erkannt – bitte mit Einheit eingeben, z. B. „48 V 20 A“.',
			qsCount: '{n} passende Geräte, die besten zuerst:',
			qsApply: 'Als Filter übernehmen',
			qsNoType: 'Bitte wählen Sie noch den Gerätetyp – die Werte sind schon eingetragen.',
			step1: 'Welchen Gerätetyp suchen Sie?',
			devices: '{n} Geräte',
			onRequest: 'auf Anfrage',
			changeType: 'Gerätetyp ändern',
			filters: 'Technische Werte',
			reset: 'Filter zurücksetzen',
			from: 'von',
			to: 'bis',
			all: 'Alle',
			onlyWith: 'Nur Geräte mit {x}',
			allChosen: 'alle gewählten müssen vorhanden sein',
			cover: 'Gerät muss den ganzen Bereich abdecken',
			within: 'Höchstwert des Geräts',
			noMatch: 'Keine Geräte für diese Kombination.',
			range: 'In den Daten: {a} – {b}',
			noData: 'Für diesen Gerätetyp noch ohne Daten: {list}.',
			optPlaceholder: 'Optionsnummern, z. B. 1, 8',
			optUnknown: 'Nicht im Optionskatalog: {list}',
			results: '{n} passende Geräte',
			resultsNone: 'Keine passenden Geräte. Gerne beraten wir Sie individuell.',
			more: 'Weitere {n} anzeigen',
			datasheet: 'Datenblatt',
			shop: 'Im Shop',
			cat_exact: 'passt',
			cat_larger: 'passt (größer)',
			cat_system: 'Systemlösung auf Anfrage',
			loadError: 'Die Produktdaten konnten nicht geladen werden. Bitte später erneut versuchen.',
			stand: 'Datenstand {d}'
		},
		en: {
			title: 'Product configurator',
			qsLabel: 'Quick search',
			qsPlaceholder: 'e.g. power supply 0-60 V 100 A 3 kW',
			qsHint: 'Enter voltage, current and/or power with unit (V, A, W, kW).',
			qsNone: 'No values recognised – please include the unit, e.g. “48 V 20 A”.',
			qsCount: '{n} matching devices, best first:',
			qsApply: 'Use as filter',
			qsNoType: 'Please choose the device type – the values are already filled in.',
			step1: 'Which type of device are you looking for?',
			devices: '{n} devices',
			onRequest: 'on request',
			changeType: 'Change device type',
			filters: 'Technical values',
			reset: 'Reset filters',
			from: 'from',
			to: 'to',
			all: 'All',
			onlyWith: 'Only devices with {x}',
			allChosen: 'all selected must be available',
			cover: 'device must cover the whole range',
			within: 'maximum value of the device',
			noMatch: 'No devices for this combination.',
			range: 'In the data: {a} – {b}',
			noData: 'No data yet for this device type: {list}.',
			optPlaceholder: 'Option numbers, e.g. 1, 8',
			optUnknown: 'Not in the option catalogue: {list}',
			results: '{n} matching devices',
			resultsNone: 'No matching devices. We will be happy to advise you individually.',
			more: 'Show {n} more',
			datasheet: 'Datasheet',
			shop: 'In the shop',
			cat_exact: 'fits',
			cat_larger: 'fits (larger)',
			cat_system: 'System solution on request',
			loadError: 'The product data could not be loaded. Please try again later.',
			stand: 'Data as of {d}'
		}
	};
	var PAGE = 25;
	var QS_ROWS = 8;

	// ------------------------------------------------------------ Hilfen

	function el( tag, props, children ) {
		var node = document.createElement( tag );
		Object.keys( props || {} ).forEach( function ( k ) {
			var v = props[ k ];
			if ( v === null || v === undefined || v === false ) {
				return;
			}
			if ( k === 'text' ) {
				node.textContent = v;
			} else if ( k === 'class' ) {
				node.className = v;
			} else if ( k === 'value' ) {
				node.value = v;
			} else if ( k.indexOf( 'on' ) === 0 ) {
				node.addEventListener( k.slice( 2 ), v );
			} else if ( v === true ) {
				node.setAttribute( k, '' );
			} else {
				node.setAttribute( k, v );
			}
		} );
		( children || [] ).forEach( function ( c ) {
			if ( c ) {
				node.appendChild( typeof c === 'string' ? document.createTextNode( c ) : c );
			}
		} );
		return node;
	}

	function fill( text, vars ) {
		return String( text ).replace( /\{(\w+)\}/g, function ( m, k ) {
			return vars && vars[ k ] !== undefined ? vars[ k ] : m;
		} );
	}

	function parseNumber( raw ) {
		var s = String( raw === undefined || raw === null ? '' : raw ).trim().replace( ',', '.' );
		return s === '' || isNaN( Number( s ) ) ? null : Number( s );
	}

	// ------------------------------------------------------------ App

	function App( root, data, lang ) {
		this.root = root;
		this.data = data;
		this.lang = T[ lang ] ? lang : 'de';
		this.registry = data.registry;
		this.devices = data.geraete;
		this.type = '';
		this.raw = {};        // Eingaben je Filter-Key, bleiben bei Typ- und Sprachwechsel erhalten
		this.qsText = '';
		this.limit = PAGE;
		this.fields = {};     // DOM-Referenzen der aktuell angezeigten Filter
		this.render();
	}

	App.prototype.t = function ( key, vars ) {
		return fill( T[ this.lang ][ key ] || key, vars );
	};

	App.prototype.label = function ( obj ) {
		return obj ? ( obj[ 'label_' + this.lang ] || obj.label_de || '' ) : '';
	};

	App.prototype.fmt = function ( value, unit ) {
		if ( value === null || value === undefined || isNaN( value ) ) {
			return '–';
		}
		var v = value;
		var u = unit || '';
		if ( ( u === 'W' || u === 'VA' || u === 'V' || u === 'A' ) && Math.abs( v ) >= 1000 ) {
			v = v / 1000;
			u = 'k' + u;
		}
		var s = String( +Number( v ).toFixed( 3 ) );
		if ( this.lang === 'de' ) {
			s = s.replace( '.', ',' );
		}
		return u ? s + ' ' + u : s;
	};

	App.prototype.deviceName = function ( d ) {
		return d[ 'name_' + this.lang ] || d.name_de;
	};

	App.prototype.typeOptions = function () {
		return this.registry.device_type ? this.registry.device_type.options : [];
	};

	/** Aktive Filter aus den Eingaben (Form wie EPS_Filter in PHP). */
	App.prototype.active = function () {
		var self = this;
		var out = {};
		Object.keys( this.raw ).forEach( function ( key ) {
			var def = self.registry[ key ];
			var r = self.raw[ key ];
			if ( ! def ) {
				return;
			}
			if ( def.type === 'slider' ) {
				var from = parseNumber( r.from );
				var to = parseNumber( r.to );
				if ( from === null && to === null ) {
					return;
				}
				if ( def.match === 'cover' ) {
					// Nur ein Wert angegeben: Gerät muss genau diesen Wert erreichen.
					out[ key ] = { from: from === null ? to : from, to: to === null ? from : to };
				} else {
					out[ key ] = { from: from === null ? -Infinity : from, to: to === null ? Infinity : to };
				}
			} else if ( def.type === 'dropdown' && r ) {
				out[ key ] = { value: r };
			} else if ( def.type === 'boolean' && r === true ) {
				out[ key ] = true;
			} else if ( def.type === 'text' ) {
				var numbers = window.EPSFilter.parseNumberList( r );
				if ( numbers.length ) {
					out[ key ] = { numbers: numbers };
				}
			} else if ( def.type === 'multiselect' && r && r.length ) {
				out[ key ] = { values: r.slice() };
			}
		} );
		return out;
	};

	App.prototype.typeDevices = function () {
		var type = this.type;
		return this.devices.filter( function ( d ) {
			return d.device_type === type;
		} );
	};

	// ------------------------------------------------------------ Aufbau

	App.prototype.render = function () {
		var self = this;
		this.root.innerHTML = '';
		this.root.setAttribute( 'lang', this.lang );

		var langSwitch = el( 'div', { class: 'eps-k-lang', role: 'group', 'aria-label': 'Sprache / Language' },
			[ 'de', 'en' ].map( function ( l ) {
				return el( 'button', {
					type: 'button',
					class: 'eps-k-lang-btn' + ( l === self.lang ? ' is-active' : '' ),
					'aria-pressed': l === self.lang ? 'true' : 'false',
					text: l.toUpperCase(),
					onclick: function () {
						if ( l !== self.lang ) {
							self.lang = l;
							self.render();
						}
					}
				} );
			} ) );

		this.root.appendChild( el( 'div', { class: 'eps-k-head' }, [
			el( 'h2', { class: 'eps-k-title', text: this.t( 'title' ) } ),
			langSwitch
		] ) );
		this.root.appendChild( this.renderQuickSearch() );
		this.main = el( 'div', { class: 'eps-k-main' } );
		this.root.appendChild( this.main );
		if ( this.data.stand ) {
			var d = new Date( this.data.stand );
			this.root.appendChild( el( 'p', { class: 'eps-k-stand', text: this.t( 'stand', {
				d: isNaN( d ) ? this.data.stand : d.toLocaleDateString( this.lang === 'de' ? 'de-DE' : 'en-GB' )
			} ) } ) );
		}
		this.renderMain();
	};

	App.prototype.renderMain = function () {
		this.main.innerHTML = '';
		this.fields = {};
		if ( this.type ) {
			this.renderFilters();
		} else {
			this.renderTypeTiles();
		}
	};

	// ---- Schritt 1: Gerätetyp

	App.prototype.renderTypeTiles = function () {
		var self = this;
		var tiles = this.typeOptions().map( function ( opt ) {
			var n = self.devices.filter( function ( d ) {
				return d.device_type === opt.key;
			} ).length;
			return el( 'button', {
				type: 'button',
				class: 'eps-k-tile' + ( n ? '' : ' is-empty' ),
				'data-type': opt.key,
				disabled: ! n,
				onclick: function () {
					self.type = opt.key;
					self.limit = PAGE;
					self.renderMain();
				}
			}, [
				el( 'span', { class: 'eps-k-tile-name', text: self.label( opt ) } ),
				el( 'span', { class: 'eps-k-tile-count', text: n ? self.t( 'devices', { n: n } ) : self.t( 'onRequest' ) } )
			] );
		} );
		this.main.appendChild( el( 'h3', { class: 'eps-k-step', text: this.t( 'step1' ) } ) );
		this.main.appendChild( el( 'div', { class: 'eps-k-tiles' }, tiles ) );
	};

	// ---- Schritt 2: Filter + Treffer

	App.prototype.renderFilters = function () {
		var self = this;
		var typeOpt = this.typeOptions().filter( function ( o ) {
			return o.key === self.type;
		} )[ 0 ];
		var typeDevices = this.typeDevices();
		var active = this.active();
		var noData = [];
		var panel = el( 'div', { class: 'eps-k-filters' } );

		Object.keys( this.registry ).forEach( function ( key ) {
			var def = self.registry[ key ];
			if ( def.type === 'entry' ) {
				return;
			}
			if ( def.applies_to && def.applies_to.length && -1 === def.applies_to.indexOf( self.type ) ) {
				return; // gilt für diesen Gerätetyp nicht (applies_to) – Eingabe bleibt erhalten, wird ignoriert
			}
			var hasData = typeDevices.some( function ( d ) {
				return window.EPSFilter.hasValue( d, key );
			} );
			if ( ! hasData && ! active[ key ] ) {
				noData.push( self.label( def ) );
				return; // ohne Daten nicht anbieten – ein aktiver Filter bleibt aber immer sichtbar
			}
			var field = self.buildField( key, def );
			if ( field ) {
				panel.appendChild( field );
			}
		} );

		this.main.appendChild( el( 'div', { class: 'eps-k-chosen' }, [
			el( 'span', { class: 'eps-k-chosen-type', text: typeOpt ? this.label( typeOpt ) : this.type } ),
			el( 'button', { type: 'button', class: 'eps-k-link', text: this.t( 'changeType' ), onclick: function () {
				self.type = '';
				self.renderMain();
			} } ),
			el( 'button', { type: 'button', class: 'eps-k-link', text: this.t( 'reset' ), onclick: function () {
				self.raw = {};
				self.limit = PAGE;
				self.renderMain();
			} } )
		] ) );

		var side = el( 'div', { class: 'eps-k-side' }, [ el( 'h3', { class: 'eps-k-step', text: this.t( 'filters' ) } ), panel ] );
		if ( noData.length ) {
			side.appendChild( el( 'p', { class: 'eps-k-nodata', text: this.t( 'noData', { list: noData.join( ', ' ) } ) } ) );
		}
		this.resultsBox = el( 'div', { class: 'eps-k-results', 'aria-live': 'polite' } );
		this.main.appendChild( el( 'div', { class: 'eps-k-layout' }, [ side, this.resultsBox ] ) );
		this.update();
	};

	App.prototype.buildField = function ( key, def ) {
		var self = this;
		var label = this.label( def );
		var hint = el( 'p', { class: 'eps-k-nomatch', hidden: true, text: this.t( 'noMatch' ) } );
		var ref = { key: key, def: def, hint: hint };
		var box;
		var changed = function () {
			self.limit = PAGE;
			self.update();
		};

		if ( def.type === 'slider' ) {
			var r = this.raw[ key ] || ( this.raw[ key ] = { from: '', to: '' } );
			var input = function ( which ) {
				return el( 'input', {
					type: 'text',
					inputmode: 'decimal',
					class: 'eps-k-num',
					'data-key': key + '_' + which,
					value: r[ which ],
					'aria-label': label + ' ' + self.t( which ),
					oninput: function ( e ) {
						r[ which ] = e.target.value;
						changed();
					}
				} );
			};
			ref.fromInput = input( 'from' );
			ref.toInput = input( 'to' );
			ref.range = el( 'span', { class: 'eps-k-range' } );
			box = el( 'div', { class: 'eps-k-field eps-k-slider', 'data-field': key }, [
				el( 'div', { class: 'eps-k-label', text: label + ( def.unit ? ' (' + def.unit + ')' : '' ) } ),
				el( 'div', { class: 'eps-k-pair' }, [ self.t( 'from' ), ref.fromInput, self.t( 'to' ), ref.toInput ] ),
				el( 'div', { class: 'eps-k-help' }, [ self.t( def.match === 'cover' ? 'cover' : 'within' ), ' · ', ref.range ] ),
				hint
			] );
		} else if ( def.type === 'dropdown' ) {
			ref.select = el( 'select', { class: 'eps-k-select', 'aria-label': label, onchange: function ( e ) {
				self.raw[ key ] = e.target.value;
				changed();
			} }, [ el( 'option', { value: '', text: this.t( 'all' ) } ) ].concat( def.options.map( function ( o ) {
				return el( 'option', { value: o.key, text: self.label( o ), selected: self.raw[ key ] === o.key } );
			} ) ) );
			box = el( 'div', { class: 'eps-k-field', 'data-field': key }, [ el( 'label', { class: 'eps-k-label', text: label } ), ref.select, hint ] );
		} else if ( def.type === 'boolean' ) {
			ref.checkbox = el( 'input', { type: 'checkbox', checked: this.raw[ key ] === true, onchange: function ( e ) {
				self.raw[ key ] = e.target.checked;
				changed();
			} } );
			ref.count = el( 'span', { class: 'eps-k-count' } );
			box = el( 'div', { class: 'eps-k-field', 'data-field': key }, [
				el( 'label', { class: 'eps-k-check' }, [ ref.checkbox, ' ' + this.t( 'onlyWith', { x: label } ) + ' ', ref.count ] ),
				hint
			] );
		} else if ( def.type === 'multiselect' ) {
			var chosen = this.raw[ key ] || ( this.raw[ key ] = [] );
			ref.boxes = def.options.map( function ( o ) {
				var cb = el( 'input', { type: 'checkbox', value: o.key, checked: -1 !== chosen.indexOf( o.key ), onchange: function ( e ) {
					var i = chosen.indexOf( o.key );
					if ( e.target.checked && i === -1 ) {
						chosen.push( o.key );
					} else if ( ! e.target.checked && i !== -1 ) {
						chosen.splice( i, 1 );
					}
					changed();
				} } );
				return { input: cb, node: el( 'label', { class: 'eps-k-check' }, [ cb, ' ' + self.label( o ) ] ) };
			} );
			box = el( 'fieldset', { class: 'eps-k-field', 'data-field': key }, [
				el( 'legend', { class: 'eps-k-label', text: label } ),
				el( 'div', { class: 'eps-k-help', text: this.t( 'allChosen' ) } )
			].concat( ref.boxes.map( function ( b ) {
				return b.node;
			} ) ).concat( [ hint ] ) );
		} else if ( def.type === 'text' ) {
			ref.names = el( 'div', { class: 'eps-k-help' } );
			box = el( 'div', { class: 'eps-k-field', 'data-field': key }, [
				el( 'label', { class: 'eps-k-label', text: label } ),
				el( 'input', { type: 'text', class: 'eps-k-text', value: this.raw[ key ] || '', placeholder: this.t( 'optPlaceholder' ), oninput: function ( e ) {
					self.raw[ key ] = e.target.value;
					changed();
				} } ),
				ref.names,
				hint
			] );
		} else {
			return null;
		}
		this.fields[ key ] = ref;
		return box;
	};

	/** Zähler, Hinweise und Treffer neu berechnen – Eingaben bleiben unangetastet. */
	App.prototype.update = function () {
		var self = this;
		var F = window.EPSFilter;
		var active = this.active();

		Object.keys( this.fields ).forEach( function ( key ) {
			var ref = self.fields[ key ];
			var def = ref.def;
			var others = F.filterDevices( self.devices, self.registry, self.type, active, key );
			var withValue = function ( state ) {
				return others.filter( function ( d ) {
					return ! F.appliesTo( def, d ) || F.matches( def, d.attributes[ key ], state );
				} ).length;
			};
			ref.hint.hidden = ! active[ key ] || withValue( active[ key ] ) > 0;

			if ( def.type === 'slider' ) {
				var ext = F.extent( def, key, others );
				ref.range.textContent = ext ? self.t( 'range', { a: self.fmt( ext.min, def.unit ), b: self.fmt( ext.max, def.unit ) } ) : '–';
				ref.fromInput.placeholder = ext ? String( ext.min ) : '';
				ref.toInput.placeholder = ext ? String( ext.max ) : '';
			} else if ( def.type === 'dropdown' ) {
				Array.prototype.forEach.call( ref.select.options, function ( opt ) {
					if ( ! opt.value ) {
						return;
					}
					var n = withValue( { value: opt.value } );
					opt.disabled = n === 0 && opt.value !== ref.select.value;
					opt.textContent = self.label( def.options.filter( function ( o ) {
						return o.key === opt.value;
					} )[ 0 ] ) + ' (' + n + ')';
				} );
			} else if ( def.type === 'boolean' ) {
				var nb = withValue( true );
				ref.count.textContent = '(' + nb + ')';
				ref.checkbox.disabled = nb === 0 && ! ref.checkbox.checked;
			} else if ( def.type === 'multiselect' ) {
				var chosen = active[ key ] ? active[ key ].values : [];
				ref.boxes.forEach( function ( b ) {
					b.input.disabled = ! b.input.checked && withValue( { values: chosen.concat( [ b.input.value ] ) } ) === 0;
				} );
			} else if ( def.type === 'text' ) {
				var known = [];
				var unknown = [];
				F.parseNumberList( self.raw[ key ] ).forEach( function ( n ) {
					var o = self.data.optionen[ String( n ) ];
					if ( o ) {
						known.push( n + ' ' + self.label( o ) );
					} else {
						unknown.push( n );
					}
				} );
				ref.names.textContent = known.join( ' · ' ) +
					( unknown.length ? ( known.length ? ' · ' : '' ) + self.t( 'optUnknown', { list: unknown.join( ', ' ) } ) : '' );
			}
		} );

		this.renderResults( F.filterDevices( this.devices, this.registry, this.type, active ) );
	};

	App.prototype.renderResults = function ( list ) {
		var self = this;
		var box = this.resultsBox;
		box.innerHTML = '';
		list = list.slice().sort( function ( a, b ) {
			var pa = a.attributes.output_power || 0;
			var pb = b.attributes.output_power || 0;
			return pa - pb || self.deviceName( a ).localeCompare( self.deviceName( b ) );
		} );
		box.appendChild( el( 'h3', { class: 'eps-k-step eps-k-count-head', text: this.t( 'results', { n: list.length } ) } ) );
		if ( ! list.length ) {
			box.appendChild( el( 'p', { class: 'eps-k-empty', text: this.t( 'resultsNone' ) } ) );
			return;
		}
		var ul = el( 'ul', { class: 'eps-k-list' } );
		list.slice( 0, this.limit ).forEach( function ( d ) {
			ul.appendChild( self.deviceCard( d ) );
		} );
		box.appendChild( ul );
		if ( list.length > this.limit ) {
			box.appendChild( el( 'button', { type: 'button', class: 'eps-k-more', text: this.t( 'more', { n: Math.min( PAGE, list.length - this.limit ) } ), onclick: function () {
				self.limit += PAGE;
				self.renderResults( list );
			} } ) );
		}
	};

	App.prototype.specLine = function ( d ) {
		var a = d.attributes || {};
		var parts = [];
		var ac = d.meta && d.meta.ac;
		if ( a.output_voltage ) {
			var u = a.output_voltage;
			parts.push( ( u[ 0 ] === u[ 1 ] ? this.fmt( u[ 1 ], 'V' ) : this.fmt( u[ 0 ], '' ) + '–' + this.fmt( u[ 1 ], 'V' ) ) + ( ac ? ' AC' : '' ) );
		}
		if ( a.output_current !== undefined ) {
			parts.push( this.fmt( a.output_current, 'A' ) );
		}
		if ( a.output_power !== undefined ) {
			parts.push( this.fmt( a.output_power, ac ? 'VA' : 'W' ) );
		}
		if ( a.form_factor && this.registry.form_factor ) {
			var ff = this.registry.form_factor.options.filter( function ( o ) {
				return o.key === a.form_factor;
			} )[ 0 ];
			if ( ff ) {
				parts.push( this.label( ff ) );
			}
		}
		return parts.join( ' · ' );
	};

	App.prototype.deviceCard = function ( d, badge ) {
		var m = d.meta || {};
		var links = [];
		if ( m.pdf_url ) {
			links.push( el( 'a', { href: m.pdf_url, target: '_blank', rel: 'noopener', text: this.t( 'datasheet' ) } ) );
		}
		if ( m.shop_url ) {
			links.push( el( 'a', { href: m.shop_url, target: '_blank', rel: 'noopener', text: this.t( 'shop' ) } ) );
		}
		return el( 'li', { class: 'eps-k-card' }, [
			badge ? el( 'span', { class: 'eps-k-badge eps-k-badge-' + badge.cls, text: badge.text } ) : null,
			el( 'div', { class: 'eps-k-card-name', text: this.deviceName( d ) } ),
			el( 'div', { class: 'eps-k-card-spec', text: this.specLine( d ) } ),
			el( 'div', { class: 'eps-k-card-foot' }, [ el( 'span', { class: 'eps-k-sku', text: d.sku } ) ].concat( links ) )
		] );
	};

	// ---- Schnellsuche (Kundenmodus)

	App.prototype.renderQuickSearch = function () {
		var self = this;
		var out = el( 'div', { class: 'eps-k-qs-out', 'aria-live': 'polite' } );
		var run = function () {
			out.innerHTML = '';
			var QS = window.EPSQuickSearch;
			if ( ! self.qsText.trim() ) {
				return;
			}
			var q = QS.parseQuery( self.qsText );
			if ( q.voltage === null && q.current === null && q.power === null ) {
				out.appendChild( el( 'p', { class: 'eps-k-help', text: self.t( 'qsNone' ) } ) );
				return;
			}
			var results = QS.search( self.devices, q, { internal: false } );
			out.appendChild( el( 'div', { class: 'eps-k-qs-head' }, [
				el( 'span', { text: results.length ? self.t( 'qsCount', { n: results.length } ) : self.t( 'resultsNone' ) } ),
				el( 'button', { type: 'button', class: 'eps-k-btn', text: self.t( 'qsApply' ), onclick: function () {
					self.applyQuickSearch( q );
				} } )
			] ) );
			if ( results.length ) {
				var ul = el( 'ul', { class: 'eps-k-list eps-k-list-compact' } );
				results.slice( 0, QS_ROWS ).forEach( function ( r ) {
					ul.appendChild( self.deviceCard( r.device, { cls: r.category, text: self.t( 'cat_' + r.category ) } ) );
				} );
				out.appendChild( ul );
			}
		};
		var input = el( 'input', {
			type: 'search',
			class: 'eps-k-qs-input',
			value: this.qsText,
			placeholder: this.t( 'qsPlaceholder' ),
			'aria-label': this.t( 'qsLabel' ),
			oninput: function ( e ) {
				self.qsText = e.target.value;
				run();
			}
		} );
		var box = el( 'div', { class: 'eps-k-qs' }, [
			el( 'label', { class: 'eps-k-label', text: this.t( 'qsLabel' ) } ),
			input,
			el( 'div', { class: 'eps-k-help', text: this.t( 'qsHint' ) } ),
			out
		] );
		run();
		return box;
	};

	/** Nur auf Klick: Gerätetyp + Spannung/Strom/Leistung aus der Schnellsuche eintragen. */
	App.prototype.applyQuickSearch = function ( q ) {
		var self = this;
		var values = window.EPSQuickSearch.toFilterValues( q );
		if ( values.device_type ) {
			this.type = values.device_type;
		}
		[ 'output_voltage', 'output_current', 'output_power' ].forEach( function ( key ) {
			if ( values[ key ] ) {
				self.raw[ key ] = { from: String( values[ key ].from ), to: String( values[ key ].to ) };
			}
		} );
		this.limit = PAGE;
		this.renderMain();
		if ( ! this.type ) {
			this.main.insertBefore( el( 'p', { class: 'eps-k-notice', text: this.t( 'qsNoType' ) } ), this.main.firstChild );
		}
		if ( this.main.scrollIntoView ) {
			this.main.scrollIntoView( { behavior: 'smooth', block: 'start' } );
		}
	};

	// ------------------------------------------------------------ Start

	function start( root ) {
		var lang = root.getAttribute( 'data-sprache' ) || 'de';
		root.classList.add( 'is-loading' );
		fetch( root.getAttribute( 'data-api' ), { credentials: 'same-origin' } )
			.then( function ( r ) {
				if ( ! r.ok ) {
					throw new Error( 'HTTP ' + r.status );
				}
				return r.json();
			} )
			.then( function ( data ) {
				root.classList.remove( 'is-loading' );
				root.epsApp = new App( root, data, lang );
			} )
			.catch( function () {
				root.classList.remove( 'is-loading' );
				root.textContent = ( T[ lang ] || T.de ).loadError;
			} );
	}

	document.addEventListener( 'DOMContentLoaded', function () {
		Array.prototype.forEach.call( document.querySelectorAll( '.eps-konfigurator[data-api]' ), start );
	} );
} )();
