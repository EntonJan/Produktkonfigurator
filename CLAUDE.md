# EPS Produktkonfigurator

## Ziel
WooCommerce-Plugin `eps-produktkonfigurator` für einen Produktkonfigurator.
Gerätedaten aus unseren Exportdateien (SelectLine, Weclapp-Umfang) in `data/geraete.json`, erzeugt mit
`tools/geraete-import.py`; später dieselbe Struktur aus Weclapp. Der Onlineshop ist seit 27.11.2026 KEINE
Datenquelle mehr (Entscheidung Enton). Lokale
Entwicklung per Docker: `docker compose up -d`, Aufruf über
`http://localhost:8080`.

## Architektur
- Zentrale Filter-Registry: `eps-produktkonfigurator/includes/filters-config.php`
  (`eps_get_filters_config()`). Filter und Oberfläche (Testseite) werden
  generisch daraus erzeugt – **keine hartkodierten Feldnamen** in Logik oder
  Templates.
- Gerätetyp (`device_type`) ist die Einstiegsfrage. Er steuert über
  `applies_to` in der Registry, welche weiteren Filter überhaupt sichtbar
  bzw. relevant sind. Ein Filter, der für den gewählten Gerätetyp nicht
  zutrifft, wird ignoriert (schließt keine Geräte aus), nicht ausgeblendet
  durch Sonderfall-Code.
- Slider-Filter haben eine `match`-Strategie:
  - `cover`: Das Gerät hat selbst einen Von-Bis-Bereich (z. B. Spannung) und
    muss den GESAMTEN gewählten Bereich abdecken.
  - `within`: Das Gerät hat einen Einzelwert (z. B. Strommaximum), der
    innerhalb von [von, bis] liegen muss.
- Mehrfachauswahl (`multiselect`, z. B. Betriebsarten; Schnittstellen laufen über die Optionsnummern): Das
  Gerät führt eine Werteliste, ALLE gewählten Werte müssen enthalten sein (UND).
  Filterlogik gibt es in PHP (`EPS_Filter`) und JS (`admin-test-page.js`) –
  beide immer gemeinsam ändern.
- Nur gültige Geräte (`EPS_Device::is_valid()`) erscheinen in Ergebnissen.
  `NT-9901`, `IND-9902`, `LG-9903` sind bewusst ungültige Testgeräte und
  bleiben es (strenge Regel P ≈ U × I ±10 %). Echte Geräte (`meta.power_rule =
  max`) dürfen weniger Leistung haben (Autoranging/Derating), aber nicht mehr
  als U × I × Kanäle +10 %; Verstöße sind Datenfehler in SelectLine/Weclapp
  (Testseite listet sie).
- Geräte kommen über `eps_get_devices()` (`includes/data-devices.php`: Geräte aus
  `data/geraete.json` + die 3 Testgeräte).
  Zusatzinfos, die keine Registry-Filter sind (AC-Festspannungen,
  Parallelschaltung, Originaltexte, Datenblatt-Link), liegen in
  `EPS_Device::$meta`.
- Regel bei fehlendem Attribut: Trifft ein aktiver, für den Gerätetyp
  zutreffender Filter zu, das Gerät hat aber keinen Wert für dieses
  Attribut, fällt das Gerät aus dem Ergebnis.
- Die Webcode/SKU-Suche ist ein eigener, exklusiver Modus: Sie ignoriert
  Gerätetyp, Regler und Dropdowns und durchsucht alle
  gültigen Geräte.
- Bereits gewählte Filterwerte werden nie stillschweigend geändert (auch
  wenn sie durch andere Filter ungültig werden) – stattdessen erscheint der
  Hinweis „Keine Geräte für diese Kombination“.

## Kunden-Frontend
Shortcode `[eps_konfigurator]` (optional `sprache="de|en"`, sonst Seitensprache), Klasse `includes/class-eps-frontend.php`.
Daten per REST `eps/v1/konfigurator` (nur gültige Geräte, Registry mit beiden Sprachen, Optionskatalog; ohne
Pretty-Permalinks `/?rest_route=/eps/v1/konfigurator`). Oberfläche `assets/js/eps-konfigurator.js`: Schnellsuche
(Kundenmodus) · Gerätetyp-Kacheln (Typen ohne Geräte „auf Anfrage“) · danach nur Filter, die laut `applies_to`
gelten und für den Typ Daten haben (aktive bleiben immer sichtbar) · Trefferliste. DE/EN-Umschalter, Eingaben bleiben
erhalten. Anfragekorb: „Zur Anfrage“ an jedem Treffer, Korb im localStorage (`eps_anfragekorb`, nur Nr. + Menge),
Formular → POST `eps/v1/anfrage` (`EPS_Frontend::rest_anfrage`): Positionen nur mit bekannten gültigen
Bestellnummern (Name aus den Gerätedaten), Filter nur mit Registry-Keys, Spamschutz Honeypot `website` + 3 s
Mindestzeit + 5 Anfragen/Stunde je IP; Versand als EPS-Anfrage Format 1 an das Anfrage-Postfach (Option
`eps_anfrage_empfaenger`, einstellbar auf der Admin-Seite „Anfrage-Vorschau“). Ohne Gerät → „Mit Beratung
fortfahren“ (Quelle `anfrageformular`, Nachricht Pflicht). Filterlogik DOM-frei in `assets/js/eps-filter.js` (gleiche Regeln wie `EPS_Filter`, Tests
`tests/filter.test.js`). Lokale Testseite: „Konfigurator (Test)“, http://localhost:8080/?page_id=13.

## Schnellsuche
Freitext wie „Stromquelle 0-30V 1kA 30kW“ → passende Geräte, Logik in
`assets/js/eps-quick-search.js` (DOM-frei, im Browser und in Node lauffähig,
Tests: `node --test tests/*.test.js`). Bewertung: exact (≤ Wunsch +20 %,
gleiche Obergrenze wie die Filter), larger, parallel/series (nur wenn laut
Daten möglich), slightly_below (−10 %, nur intern). Im Kundenmodus
(`internal: false`) werden parallel/series zu „system“ (auf Anfrage),
„slightly_below“ entfällt. Leistung zählt nur, wenn angegeben; ohne Angabe ist U × I keine Pflicht – reichen U und I einzeln, aber P < U × I, wird das Gerät „autoranging“ (nur DC; leistungsgeführter Ausgang, z. B. EA; gleiche Stufe wie larger, bei Gleichstand mehr Leistung zuerst, Hinweis mit Arbeitspunkt). Abschaltbar: Option `autoranging: false` (Admin-Haken „Autoranging zulassen“, Kunden-Haken „Spannung und Strom werden gleichzeitig benötigt“ – nur sichtbar bei U und I ohne P; landet als Zusatz im Anfragetext) oder Freitext wie „Spannung und Strom gleichzeitig“/„kein Autoranging“ (`q.simultaneous`, eng gefasstes Muster = `_GLEICHZEITIG` in der Produktsuche) → P = U × I ist Pflicht; AC-Festspannungen
müssen ±10 % passen. Zusatzkriterien im Freitext: Bauform (19 Zoll/Rack/HE/U, Desktop, Schrank, Einbau,
DIN Rail, Tower → `form_factor`), bidirektional, Netzrückspeisung (`mains_regeneration`),
wassergekühlt (`meta.water` ja/option), Ausgangsfrequenz in Hz (`meta.f_fixed`,
`f_ranges`, `f_option`). Bekannte Abweichung schließt aus, fehlende Angabe → Hinweis
`feature_unknown:…`, nur als Option → `feature_option:…`. Gemeinsame Testfälle mit der
EPS-Produktsuche: `tests/gemeinsame-suchfaelle.json` (in beiden Repos identisch halten;
Node-Test wandelt die Testgeräte über `tools/shop-import.py --json` um).
„In Filter übernehmen“ setzt Gerätetyp + Regler
(Spannung cover = U, Strom/Leistung within [Wunsch, Obergrenze]; Leistung nur, wenn angegeben oder U und I gleichzeitig verlangt) nur auf
ausdrücklichen Klick.

## Anfragen (EPS-Anfrage, Format 1)
Anfragekorb, Anfragefeld der Homepage und später der Shop erzeugen dieselbe Struktur
(`includes/class-eps-anfrage.php`): Mail an das Anfrage-Postfach mit Textblock
`--- EPS-Anfrage --- … --- Ende ---` im Mailtext und Anhang `EPS-Anfrage.json`. Die EPS-Produktsuche
liest beides (`anfrage_format.py`). Beschreibung, JSON Schema und Beispiele: `tests/eps-anfrage/`
(in beiden Repos identisch halten). Test: `php tests/eps-anfrage.test.php` – der Textblock muss Zeichen
für Zeichen der `.txt`-Datei entsprechen. Vorschau zum Ausprobieren: Admin „Konfigurator Test“ →
„Anfrage-Vorschau“ (versendet nur auf Klick, Empfänger über Option/Filter `eps_anfrage_empfaenger`).

## Optionen-Katalog
Zentraler Katalog (`eps_get_options_catalog()`, `includes/options-catalog.php`) mit den echten EPS-Optionen:
69 Optionen, lückenlos nummeriert 1 bis 69 (Quelle: `Optionskatalog-800000er_ab-2018.xlsx`, Chef-Freigabe 12.11.2026,
Stand nach Umbau 16.11. und Ergänzung 26.11.2026 (Nr. 69 SC-Schnittstelle = 804069); Zubehör ist darin aufgegangen, es gibt keine 5xx-Nummern mehr). Artikelnummer in
Weclapp = `80` + Kategorie-Ziffer (2 AC-DC, 3 E-Lasten, 4 AC-AC, 5 DC-DC, 6 DC-AC, 7 Lade/USV) + Optionsnummer
3-stellig, z. B. 802001; `articles` führt sie je Gerätetyp nur dort, wo die Option vorkommt. Englische Namen sind
Übersetzungsvorschläge. Jedes Gerät führt nur die für es tatsächlich verfügbaren Nummern als Teilmenge
(`option_numbers`; in Weclapp das Textfeld `eps_optionen`, z. B. „1, 3, 8“). Die Options-Suche ist ein Textfeld mit
UND-Verknüpfung mehrerer Nummern, exaktem Zahlenvergleich; eine Nummer außerhalb des Katalogs ergibt einen Hinweis
und 0 Treffer. Schnittstellen sind teils gruppiert (Option 8 = USB/RS232/RS485/CAN/CANopen/Profibus/Modbus-TCP,
Option 12 = Profinet/EtherCAT/DeviceNet); Entscheidung 18.11.2026: Schnittstellen werden im Konfigurator über die Optionsnummern gefiltert (Optionssuche), nicht über eigene Felder pro Schnittstelle; ein Filter „CAN“ trifft damit alle Geräte mit Option 8.
Bis Weclapp: Optionsnummern je Gerät aus den SelectLine-Optionstexten (`_EPSOPTION1–6`) über die Zuordnungstabelle
`tools/optionen-zuordnung.csv` (Text → Opt.-Nr.; nur Spalte „Opt.-Nr.“ zählt, „Vorschlag (unsicher)“ nicht; Handänderungen
bleiben erhalten). Neue Texte: `python tools/optionen-zuordnung.py <…/Stammdaten-Export>`, danach `geraete-import.py`.
Eine Option kann laut Datenblatt bei einem Gerätetyp vorkommen, für den es (noch) keinen 80x-Artikel gibt – die Nummer
bleibt am Gerät, die fehlenden Artikel stehen in `Stammdaten-Export/Ergebnis/Optionen-je-Geraet_Zuordnung.xlsx`.

## Zweisprachigkeit
Alle Bezeichnungen (Filter, Optionen, Gerätetypen) existieren als
`label_de`/`label_en`-Paar.

## Arbeitsweise
Änderungen immer im laufenden Docker-Setup testen (nicht nur Syntaxcheck)
und das Ergebnis berichten. Tests: `node --test tests/*.test.js`, `php tests/eps-anfrage.test.php`,
`php tests/filter.test.php`. Auf dem EPS-Rechner gibt es kein PHP – dann über das WordPress-Image:
`docker compose run --rm --no-deps -v "${PWD}:/repo" -w /repo wordpress php tests/filter.test.php`.
Zeilenenden sind per `.gitattributes` auf LF festgelegt. Offene Punkte: `TODO.md`. Testdaten bleiben klar als Testdaten
erkennbar (z. B. Testoptionen, offensichtlich ungültige Geräte). 

## Weitergabe an Kollegen (ohne Docker)
- `tools/portabel-bauen.py <php-…-nts-Win32-x64.zip> <wordpress-…-de_DE.zip> <sqlite-database-integration.zip>` →
  `dist/EPS-Produktkonfigurator-portabel.zip`: PHP + WordPress (SQLite) + Plugin, `Start.bat` richtet beim ersten Start
  ein und öffnet „Konfigurator Test“ (Auto-Login nur 127.0.0.1, Port 8090, Mails als .eml in `Anfragen/`).
- `tools/offline-html.php [empfaenger]` → `dist/EPS-Produktkonfigurator_offline.html`: nur Kunden-Oberfläche als eine Datei,
  Anfrage per mailto. PHP auf dem EPS-Rechner über Docker (siehe Arbeitsweise).
- `dist/` ist in `.gitignore`.

## Gerätedaten (Quelle: Exportdateien, nicht der Shop)
Aktualisieren: neuen SelectLine-Export nach `…\Stammdaten-Export` legen (Artikel.csv, Artikelfremdbezeichnung.csv),
dann im Repo-Hauptordner `python tools/geraete-import.py "<…>\Stammdaten-Export"` → `data/geraete.json`.
Umfang = was nach Weclapp umzieht: aktive Artikel mit neuer Nr. 2xxxxx–7xxxxx plus Altartikel 1xxxxx mit
Nummernvorschlag (`Ergebnis\Nummernvorschlaege_429_Altartikel.xlsx`; SelectLine-Nr. bleibt Bestellnummer, neue Nr.
in `meta.weclapp_nr`, `meta.number_status = vorschlag`). Nur Geräte mit U/I/P; Gerätetyp = Nummernkreis
(2 AC/DC, 3 E-Last, 4 AC/AC, 5 DC/DC, 6 DC/AC, 7 Ladegeräte/USV). Werte aus den Datenblattfeldern `_EPS…`
(Ausgang U/I/P, Netzanschluss, Temperatur, Anzeige, Kühlung, Bauform, Ausgangsfrequenz, Parallel-/Reihenschaltung,
Funktionsgenerator, Netzrückspeisung, Bidirektional, Betriebsarten, Widerstand), EN-Namen aus
Artikelfremdbezeichnung. Kein Datenblatt-/Shop-Link mehr (kommt mit Datenblatt-Converter/Weclapp).
`tools/shop-import.py` bleibt nur für die gemeinsamen Testfälle mit der EPS-Produktsuche (`--json`).
