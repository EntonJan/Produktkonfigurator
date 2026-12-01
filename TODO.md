# TODO – EPS Produktkonfigurator

Stand: 27.11.2026 · Grundlage: kompletter Repo-Stand (Commit `31fda45` + nicht committete Änderungen).
Geprüft: `node --test tests/*.test.js` → 29/29 grün. `php tests/eps-anfrage.test.php` lief nicht, weil auf
dem Rechner kein PHP installiert ist (nur im Docker-Container).

Erledigt am 27.11.2026: alle mit [x] markierten Punkte. **Datenquelle umgestellt: Onlineshop entfällt, Geräte
kommen aus dem SelectLine-Export (Weclapp-Umfang, `tools/geraete-import.py`, 1307 Geräte, alle 6 Typen).**
Dadurch erledigt/geändert: Filter ohne Daten, DC/DC/Ladegeräte, Inline-Daten; neu offen siehe unten.
Weiter: (P1-Bugs, Kunden-Frontend [eps_konfigurator] mit
Gerätetyp-Einstieg, Schnellsuche und DE/EN; Anfragekorb folgt). Der Multi-Select-Filter
Betriebsarten ist eingebaut, hat aber noch keine Gerätedaten. Schnittstellen laufen laut Entscheidung vom 18.11.2026
über die Optionsnummern (Options-Suche), nicht als eigener Filter.

Priorität: **P1** = falsches Ergebnis oder Datenverlust · **P2** = stört / bald nötig · **P3** = schön zu haben

---

## 1. Bugs und Schwachstellen

### Filter und Regler

- [x] **P1 – Regler ändern gewählte Werte ohne Hinweis.** Betrifft zwei Stellen:
  - `admin-test-page.js` → `applyExtent()`: Ein aktiver, bewegter Regler wird auf die neue Spanne
    zusammengeschoben, wenn ein anderer Filter oder der Gerätetyp die Geräteauswahl einschränkt.
  - `class-eps-admin-test-page.php` → `get_range_value()`: Werte aus der URL werden auf die Spanne der
    Daten gekürzt. Beispiel: „In Filter übernehmen“ mit 2000 V wird still zu 1500 V. Danach erscheinen
    Geräte, die die Anforderung nicht erfüllen.
  - Das widerspricht der Regel in CLAUDE.md („nie stillschweigend ändern“). Lösung: Wert behalten und den
    Hinweis „Keine Geräte für diese Kombination“ zeigen.
- [x] **P1 – Options-Suche fehlt in der Live-Berechnung (JS).** `collectFieldState()` kennt den Typ `text`
  nicht. Dadurch rechnen Reglergrenzen und Dropdown-Zähler so, als wäre keine Optionsnummer eingegeben.
- [x] **P1 – Typ `multiselect` wird nicht ausgewertet.** In `EPS_Filter::device_matches_registry_filters()`
  fällt er in den `default`-Zweig und schließt nichts aus. Sobald Schnittstellen oder Betriebsarten
  eingetragen werden, wirkt der Filter, filtert aber nicht.
- [x] **P2 – Viele Filter sind wirkungslos, weil die Shopgeräte keine Werte dafür haben.**
  - Keines der 748 Geräte hat: `input_voltage`, `operating_temp`, `resistance_range`, `display`,
    `cooling`, `output_frequency`, `parallel_operation`, `function_generator`, `option_numbers`.
  - Folge: Wer einen dieser Filter einschaltet, bekommt 0 Treffer. Die Regler stehen auf 0–0.
  - Bis die Weclapp-Daten kommen, diese Filter ausgrauen und den Hinweis „noch keine Daten“ zeigen.
- [x] **P2 – Parallelschaltung kommt aus den falschen Feldern.** Die Shopdaten haben sie in `meta.parallel`
  und `meta.parallel_max`. Der Filter `parallel_operation` liest aber `attributes`. `shop-import.py` sollte
  das Attribut befüllen (`master_slave` / `not_available`).
- [x] **P2 – Gerätetypen ohne Geräte.** *(Stand 27.11.: Der Shop selbst hat keine DC/DC- und keine Ladegeräte-Kategorie;
  im Frontend sind die Kacheln deshalb „auf Anfrage“ und nicht anklickbar. Offene Frage an den Chef: Gehören die
  EPS/MCDCR „DC Konverter“ (24 Geräte, im Shop unter AC/DC) zu DC/DC, die Batterietester EPS/BT zu Ladegeräte?)*
  - Die Shopdaten enthalten **keine DC/DC- und keine Ladegeräte** (Verteilung: 430 AC/DC, 130 AC/AC,
    123 E-Last, 65 DC/AC).
  - Wählt man diese Typen als Einstiegsfrage, gibt es immer 0 Treffer. Ladegeräte haben nur das ungültige
    Testgerät LG-9903.
  - Prüfen, ob `GERAETETYP` in `shop-import.py` die Shop-Kategorien vollständig abbildet.
- [x] **P2 – „Anwendungsbereich“ ist ohne Funktion.**
  - Kein Shopgerät hat `application_tags`. Das Dropdown zeigt nur die Tags der drei ungültigen Testgeräte
    (Consumer, Industrie, Automotive, Werkstatt). Jede Auswahl ergibt 0 Treffer.
  - Außerdem wird der Bereich ohne Hinweis ignoriert, sobald irgendein Registry-Filter aktiv ist (Modus 2a
    gewinnt gegen 2b).
- [x] **P2 – Die Konfliktprüfung U/I/P passt nicht zu echten Geräten.**
  - `EPS_Filter::detect_conflict()` verlangt P = U × I ±10 %. Gültige Autoranging-Anfragen wie
    60 V / 1000 A / 30 kW gelten damit als „Konflikt“.
  - Nur P > U × I + 10 % sollte als Konflikt gelten (gleiche Regel wie `power_rule = max`).
  - Dazu kommt ein Gleichheitsvergleich von Fließkommazahlen (`from === to`).
- [ ] **P3 – Bauform ist ein Einzelwert.** Ein Gerät, das als Tischgerät und 19"-Einschub lieferbar ist,
  passt nur in eine der beiden Kategorien. Langfristig als Mehrfachwert führen.

### Schnellsuche (`eps-quick-search.js`)

- [x] **P1 – Der Tausenderpunkt wird als Dezimalpunkt gelesen.** „1.500 W“ ergibt 1,5 W (getestet).
  Ein Punkt mit genau drei Ziffern danach sollte als Tausender gelten.
- [ ] **P2 – Bei mehreren Spannungen gewinnt die letzte.** „Eingang 400V Ausgang 0-60V“ funktioniert nur
  zufällig. „Ausgang 60V, Eingang 400V“ ergibt 400 V. Wörter wie Eingang/Input/Netz sollten die Zahl
  danach als Eingangsspannung markieren.
- [ ] **P2 – Werte ohne Trennzeichen werden übersehen.**
  - „30V100A“: nur die Spannung wird erkannt.
  - „3x400V“: gar nichts wird erkannt, weil `TOKEN` vor der Zahl ein Nicht-Wortzeichen verlangt.
- [ ] **P3 – „Quelle-Senke“ zählt als reine E-Last.** Bidirektionale Geräte wie TSDCR oder PUB fallen
  damit heraus. Bei „Quelle“ und „Senke“ zusammen sollte die Suche `bidirectional` setzen statt
  `e_load`.

### Anfrage (`class-eps-anfrage.php`)

- [x] **P1 – Fester Name für die Temp-Datei.** `senden()` schreibt immer `<tmp>/EPS-Anfrage.json`. Zwei
  Anfragen gleichzeitig überschreiben sich, und eine Kundin bekommt den Anhang eines anderen Kunden.
  Lösung: für jede Anfrage einen eigenen Unterordner anlegen (Dateiname bleibt `EPS-Anfrage.json`).
- [x] **P2 – Rückgabewerte werden nicht geprüft.** `file_put_contents()` kann scheitern, dann geht die Mail
  ohne Anhang raus. Bei einem Fehler von `wp_mail()` wird nichts protokolliert.
- [x] **P2 – Feste Texte passen nicht zu jeder Quelle.**
  - Der Mailtext beginnt immer mit „Neue Anfrage über die Homepage“, auch bei Anfragen aus dem
    Konfigurator.
  - `betreff()` ergibt bei leerer oder unbekannter Quelle „über den Homepage“.
- [x] **P2 – `sprache = en` wirkt nicht.** Fehlermeldungen von `pruefen()`, Betreff und Mailtext sind nur
  deutsch. Für die Mail an EPS ist das in Ordnung; die Meldungen im Formular müssen aber zweisprachig
  sein.

### Daten und Validierung

- [x] **P2 – Optionskatalog veraltet.**
  - `options-catalog.php` hat 68 Optionen. Freigegeben sind 69: Nr. 69 „SC-Schnittstelle (EtherCAT,
    CANopen, Profibus)“ = 804069 fehlt.
  - Der Docblock nennt noch „Stand 16.11.“.
- [x] **P2 – Testgeräte verwenden echte Optionsnummern.** NT-9901 hat `[2, 6]`, IND-9902 hat `[4, 7]`.
  Früher waren das Testoptionen, heute sind es echte Optionen (19"-Einbaurahmen, Schrank …).
  Entweder leeren oder klar erkennbare Testnummern verwenden (Regel „Testdaten bleiben erkennbar“).
- [x] **P3 – PHP-Notice möglich.** `get_validation_errors()` liest `$this->meta['channels']` ohne `isset`.
- [x] **P3 – Ein Shopgerät hat keine Spannung** (`output_voltage` fehlt). Den Datenfehler im Shop klären.

### Technik und Repo

- [x] **P1 – Zeilenenden: 22 Dateien sind „geändert“, obwohl sich nichts geändert hat.** Ursache ist
  LF → CRLF (`git diff --ignore-cr-at-eol` ist leer). Lösung: `.gitattributes` mit `* text=auto eol=lf`
  anlegen, danach `git add --renormalize .`. Sonst werden echte Änderungen in diesem Rauschen übersehen.
- [x] **P2 – Doppeltes Einlesen der Gerätedaten.** `eps_get_shop_devices_stand()` liest die 733-KB-JSON bei
  jedem Aufruf neu ein, zusätzlich zu `eps_get_shop_devices()`. Den Stand im selben statischen Cache
  ablegen.
- [ ] **P2 – Alle 751 Geräte stehen als Inline-JS in der Seite** *(Frontend nutzt schon REST `eps/v1/konfigurator`, ca. 570 KB ungezippt; Testseite noch Inline)* (rund 700 KB). Für die Admin-Testseite ist
  das in Ordnung. Für das Frontend REST-Endpunkt oder Transient nutzen und nur benötigte Felder senden.
- [ ] **P3 – Zwei Datenquellen für dieselben Werte.** `voltage_min/max`, `current_max` und `power_max`
  stehen zusätzlich zu `attributes`. Die Validierung nutzt die Felder, die Filter die Attribute; laufen
  sie auseinander, entstehen Fehler (siehe Aufräumen).

---

## 2. Fehlende Funktionen gegenüber dem Zielbild

| Zielbild | Stand | Fehlt |
|---|---|---|
| Gerätetyp als erste Frage | nur ein Dropdown auf der Admin-Testseite, „Alle“ möglich | echter Einstiegsschritt im Frontend |
| 18 Filter | 16 Registry-Filter + Gerätetyp + SKU-Suche (Schnittstellen über Optionsnummern) | Daten für die Filter |
| Anfragekorb | Datenformat und Admin-Vorschau fertig | Korb-Oberfläche, Formular, Versand aus dem Frontend |
| V/A/W-Schnellsuche | Logik und Tests fertig, Oberfläche nur im Admin | Frontend-Feld, Kundenmodus |
| DE/EN | `label_de` und `label_en` überall vorhanden | Umschaltung; nichts verwendet `label_en` |

### Gerätetyp als erste Frage
- [x] **P1 – Es gibt kein Frontend.** Alles läuft über die Admin-Testseite („TEMPORÄR“). Es fehlen:
  - Shortcode oder Gutenberg-Block (z. B. `[eps_konfigurator]`), auch zum Einbinden neben der Shopliste.
  - Eigene Frontend-Assets.
  - Ein öffentlicher Datenendpunkt (REST, nur gültige Geräte, nur benötigte Felder).
- [x] **P1 – Einstiegsschritt mit 6 Kacheln** (AC/AC, AC/DC, DC/AC, DC/DC, E-Last, Ladegerät). Erst danach
  erscheinen die passenden Filter.
  - Kein „Alle“ im Kundenmodus.
  - Typen ohne Geräte ausgrauen (siehe Bug DC/DC / Ladegeräte).
- [x] **P2 – Gerätetyp ändern, ohne gewählte Filter zu verlieren.** Filter, die für den neuen Typ nicht
  gelten, ausblenden und behalten (heute nur in der Testseite gelöst).

### 18 Filter
- [x] **P1 – Multi-Select-Filter umsetzen** (Registry, Filterlogik PHP + JS, Oberfläche):
  - ~~`interfaces` (Schnittstellen)~~ – entfällt: Schnittstellen werden über die Optionsnummern gefiltert
    (Entscheidung 18.11.2026, CLAUDE.md). Offen: Optionsnummern einzelnen Schnittstellen zuordnen (z. B. „CAN“ → 8).
  - `operating_modes` (Betriebsarten): CV / CC / CP / CR / CC+-.
  - Zählung: 15 Registry-Filter + Betriebsarten = 16, dazu SKU-Suche; Schnittstellen stecken in der Options-Suche.
- [ ] **P2 – Datenherkunft für jeden Filter festlegen.** Für jeden der 18 Filter in der Registry vermerken,
  woher der Wert kommt: Shop, Weclapp-Feld `eps_…` oder Datenblatt-Converter. Dafür ein Feld `source`
  in der Registry, damit Datenlücken sichtbar sind.
- [ ] **P2 – Weclapp als Datenquelle.** Ein Importer (`tools/weclapp-import.py` oder PHP mit Transient-Cache)
  mit demselben Ausgabeformat wie `shop-import.py`. API-Token nur in `wp-config.php` oder einer Option,
  **nie im Repo**.
- [x] **P2 – Options-Suche mit echten Daten.** Seit 30.11.2026 haben 1125 von 1307 Geräten `option_numbers`
  (Zuordnung der Optionstexte, `tools/optionen-zuordnung.csv`).
- [ ] Offen daraus: 15 unsichere Zuordnungen, 94 Texte ohne Katalog-Option (Garantie, Kalibrierung, TSDCR …),
  26 fehlende 80x-Artikel je Gerätetyp – Chef, siehe `Optionen-je-Geraet_Zuordnung.xlsx`.
  Zusätzlich die Eingabe nach Name erlauben (z. B. „Wasserkühlung“ → 1).

### Anfragekorb
- [x] **P1 – Korb im Frontend:**
  - „Zur Anfrage hinzufügen“ in der Trefferliste.
  - Menge ändern und entfernen.
  - Inhalt im `localStorage`, ohne Login.
  - Zähler im Kopfbereich.
- [x] **P1 – Anfrageformular:**
  - Kundenfelder wie in `EPS_Anfrage::KUNDENFELDER`, Wunschtermin, Nachricht, Datenschutz-Checkbox mit
    Link.
  - Versand über REST oder `admin-post.php` mit Nonce.
  - Antwort mit Anfrage-Nr. und Bestätigung.
- [x] **P1 – Spamschutz für das öffentliche Formular:** Honeypot-Feld, Zeitsperre und Rate-Limit pro IP.
  Kein CAPTCHA-Zwang, aber vorbereitet.
- [x] **P2 – Aktuelle Suche mitschicken.** `suche.text`, `suche.geraetetyp` und `suche.filter` automatisch
  aus dem Zustand des Konfigurators übernehmen. Das Format ist vorhanden, wird heute aber nur aus dem
  Admin-Formular befüllt.
- [ ] **P2 – Eingangsbestätigung an den Kunden** (DE/EN), mit Anfrage-Nr. und ohne JSON-Anhang.
- [x] **P2 – Einstellungsseite:** Empfänger `eps_anfrage_empfaenger` und Absender. Die Option wird heute
  gelesen, aber nirgends gesetzt.
- [x] **P3 – „Mit Beratung fortfahren“:** ein Weg ohne Artikel zu einer reinen Textanfrage (Quelle
  `anfrageformular`).

### V/A/W-Schnellsuche
- [x] **P1 – Schnellsuche im Frontend.** Die Logik ist DOM-frei und getestet; es fehlt die
  Kunden-Oberfläche mit `internal: false`:
  - keine Kategorie „knapp darunter“
  - „System auf Anfrage“ statt parallel/seriell
- [x] **P2 – Treffer der Schnellsuche direkt in den Anfragekorb übernehmen.**
- [ ] **P2 – Restliche Werte übernehmen.** „In Filter übernehmen“ setzt nur U/I/P und den Gerätetyp.
  Bauform, bidirektional und Netzrückspeisung erkennt die Suche bereits; sie sollten auch die passenden
  Filter setzen.
- [ ] **P3 – Englische Eingaben testen** („power supply 0-30V 1kA“, „electronic load“). Die Regeln sind
  da, aber `gemeinsame-suchfaelle.json` hat keine englischen Fälle.

### DE/EN
- [x] **P1 – Sprachumschaltung** *(im Frontend; Admin-Testseite bleibt deutsch)*. Überall wird hart `label_de` ausgegeben (PHP-Templates, JS-Registry,
  `device_type_labels`). Nötig ist eine Hilfsfunktion `eps_label( $def )`, die je nach Sprache
  (`determine_locale()` oder Parameter) `label_de` oder `label_en` liefert. Dieselbe Funktion im JS.
- [ ] **P1 – Feste Oberflächentexte übersetzbar machen.** Die Texte sind zwar in `__()` gesetzt, aber es
  gibt keine `languages/`-Datei (`.pot` / `en_US.po`), und die Textdomain wird nie geladen
  (`load_plugin_textdomain` fehlt).
- [ ] **P2 – Englische Gerätenamen.** `name_en` ist bei allen 748 Geräten gleich `name_de`. Lösung über
  Weclapp-Feld oder Converter.
- [ ] **P2 – Englische Optionsnamen prüfen.** Laut Docblock sind die EN-Namen der Optionen nur
  Übersetzungsvorschläge.
- [x] **P3 – Zahlen und Einheiten nach Sprache formatieren** (Komma/Punkt).

### Shop und WooCommerce
- [ ] **P2 – Verbindung zu WooCommerce.** Das Plugin verlangt WooCommerce, nutzt aber keine einzige
  Funktion davon. Gerät ↔ WC-Produkt über die SKU verknüpfen (Link zur Produktseite, später Filter
  neben der Produktliste).

---

### Offen nach dem Anfragekorb (27.11.2026)
- [ ] **P1 – Echten Versand einmal testen.** Die Docker-Umgebung hat keinen Mailserver; Validierung, Spamschutz und
  Formular sind geprüft, der erfolgreiche Versand noch nicht (z. B. mit WP Mail SMTP oder auf der echten Seite).
- [ ] **P2 – Datenschutzseite in WordPress festlegen** (Einstellungen → Datenschutz), dann erscheint der Link im Formular.
- [ ] **P2 – Eingangsbestätigung an den Kunden** – bewusst noch nicht: Mails an frei eingegebene Adressen sind ein
  Spam-Risiko; erst mit echtem Mailversand und Rate-Limit-Erfahrung.

### Neu durch die Umstellung auf den SelectLine-Export (27.11.2026)
- [ ] **P1 – Datenblatt-Links fehlen.** Der Shop lieferte `pdf_url`; der Export hat keine. Kommt mit
  Datenblatt-Converter → Weclapp (Pipeline-Schritt 7) oder einer Liste Bestellnummer → PDF.
- [ ] **P2 – 17 Geräte mit Datenfehlern in SelectLine** (P > U × I × Kanäle, z. B. 400351 BV45TS-FB 450000 statt
  45000 VA im Zahlenfeld, MCTSR/TSDCR-Systeme). Liste: Testseite „Konfigurator Test“ → Validierung.
- [x] **P2 – Optionsnummern je Gerät.** Per Abgleich der Texte (`tools/optionen-zuordnung.py`, 30.11.2026);
  später direkt aus Weclapp (`eps_optionen` bzw. Optionsartikel am Gerät).
- [ ] **P2 – Nummernvorschläge freigeben.** 270 Altartikel laufen mit SelectLine-Nr.; nach Freigabe des Chefs
  `meta.weclapp_nr` als Bestellnummer verwenden.
- [ ] **P2 – Weclapp-Import** (`tools/geraete-import.py --weclapp` o. ä.) mit denselben Feldern (eps_-Attribute).
- [ ] **P3 – Eingangsspannung ohne Toleranzen** (±10 % aus „230 V ±10 %“ wird nicht eingerechnet).

## 3. Vorschläge zum Aufräumen

- [x] **`.gitattributes` anlegen und Zeilenenden normalisieren.** Das kommt als Erstes, als eigener Commit
  (siehe Bug P1).
- [ ] **Dokumentation aktualisieren** (CLAUDE.md und README erledigt 27.11., Plugin-Header offen)**:**
  - CLAUDE.md: Optionskatalog „1 bis 12“ → „1 bis 69“.
  - README: „Status: nur Grundgerüst“ und „Stand 27.10.2026“ sind veraltet; die Daten sind vom
    02.11.2026.
  - Plugin-Header: `example.com`-Platzhalter und Version `0.1.0`.
- [ ] **Veraltete Kommentare bereinigen:**
  - „Mock-Geräte“ in `class-eps-admin-test-page.php`, `shop-devices.php` und `options-catalog.php`.
  - Hinweise „Loop 5b/5c“ (Entwicklungsverlauf statt Erklärung).
  - Den falschen Kommentar „Gerätetyp gilt unabhängig vom Modus als Hart-Filter“: Die SKU-Suche ignoriert
    den Typ, wie in CLAUDE.md beschrieben.
- [ ] **Admin-Testseite aufteilen.** `class-eps-admin-test-page.php` hat 42 KB. Filterzustand aus GET lesen
  (`EPS_Filter_State`), Rendering der Feldtypen (Template-Partials) und Seite trennen. Das Frontend kann
  denselben Zustand und dieselben Partials nutzen.
- [ ] **Filterlogik nur einmal schreiben.** `cover`/`within`/Dropdown/Boolean/Text gibt es doppelt, in PHP
  (`EPS_Filter`) und in JS (`admin-test-page.js`), und die Versionen sind schon auseinandergelaufen
  (Text fehlt im JS). Möglichkeiten:
  - Die JS-Logik als DOM-freies Modul wie `eps-quick-search.js`, mit Node-Tests.
  - Ein gemeinsamer Testfall-Katalog (JSON), gegen den PHP und JS laufen.
- [ ] **Geräteklasse vereinfachen.** `voltage_min/max`, `current_max` und `power_max` aus `attributes`
  ableiten statt doppelt zu speichern. `category`, `tek_flag` und `application_tags` entfernen oder
  befüllen; heute werden sie nirgends sinnvoll genutzt.
- [x] **Anwendungsbereich-Modus entfernen** (`EPS_Filter::by_application`, Dropdown), solange es keine
  Daten gibt. Oder ihn als Registry-Filter (`multiselect`) neu aufsetzen.
- [ ] **Dateien zusammenfassen.** `mock-devices.php` nur noch für die 3 Testgeräte, umbenennen in
  `test-devices.php`. `shop-devices.php` durch eine Datenquellen-Schnittstelle ersetzen
  (`eps_get_devices()` → Shop-JSON | Weclapp), damit der Wechsel zu Weclapp nur eine Stelle betrifft.
- [ ] **Optionskatalog als Daten führen.** `options-catalog.php` (14 KB PHP-Array) aus einer
  JSON- oder CSV-Datei erzeugen, die aus der Optionskatalog-Excel exportiert wird. Ein Skript in
  `tools/`, damit Excel und Plugin nicht auseinanderlaufen (siehe 68 vs. 69).
- [ ] **Inline-Styles entfernen.** In `class-eps-admin-anfrage-page.php` die Styles ins CSS verschieben und
  die `phpcs:ignore`-Ausgaben durch `wp_kses_post` bzw. `esc_attr` direkt ersetzen.
- [ ] **PHP-Tests im Docker laufen lassen** (`tests/filter.test.php` angelegt, Aufruf in CLAUDE.md – CI offen)**.** Auf dem Rechner gibt es kein PHP. Ein Skript, z. B.
  `docker compose exec wordpress php …/tests/eps-anfrage.test.php`, in README und CLAUDE.md
  dokumentieren. Zusätzlich Tests für `EPS_Device::is_valid()` und `EPS_Filter::by_registry()`
  (cover/within/applies_to/fehlendes Attribut).
- [ ] **CI (GitHub Actions):** `node --test` plus PHP-Tests bei jedem Push.
- [x] **`.gitignore` ergänzen:** `__pycache__/`, `*.pyc`. Prüfen, ob die Shopdaten (733 KB) im Repo bleiben
  sollen; mit einem Gerät pro Zeile ist das für Diffs vertretbar.
- [ ] **`Werte-Kategorisierung-Produktkonfigurator.pdf`** nach `docs/` verschieben. Die 18 gewählten Filter
  dort festhalten, damit „18 Filter“ im Repo nachprüfbar ist.
