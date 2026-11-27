# EPS Produktkonfigurator

Ein WordPress-Plugin, das einen Produktkonfigurator für WooCommerce bereitstellt.

## Status

Filter-Registry, Filterlogik, Schnellsuche, Optionskatalog (69 Optionen) und Anfrageformat
(EPS-Anfrage Format 1) sind fertig und laufen auf der Admin-Testseite „Konfigurator Test“.
Kunden-Frontend: Shortcode `[eps_konfigurator]` auf einer beliebigen Seite einfügen (Gerätetyp als Einstieg,
Filter, Trefferliste, Schnellsuche, DE/EN). Der Anfragekorb fehlt noch – offene Punkte siehe `TODO.md`.

## Voraussetzungen

- WordPress ab 6.0
- PHP ab 7.4
- WooCommerce (muss installiert und aktiviert sein)

## Daten

Die Geräte kommen aus unseren Exportdateien (SelectLine-Export, genau der Weclapp-Umfang) – nicht mehr aus dem
Onlineshop. Datei: `data/geraete.json` (1307 Geräte, alle 6 Gerätetypen, Stand Export 10.11.2026).
Aktualisieren im Repo-Hauptordner: `python tools/geraete-import.py "<…>\Stammdaten-Export"`.
Später liefert Weclapp dieselbe Struktur. Optionsnummern je Gerät und Datenblatt-Links fehlen noch.

## Schnellsuche

Testseite „Konfigurator Test“ → oberster Kasten: Kundenanfrage als Freitext (z. B. „Stromquelle 0-30V 1kA 30kW“),
Ergebnis sofort beim Tippen, „In Filter übernehmen“ setzt die Regler. Logik: `assets/js/eps-quick-search.js`,
Tests: `node --test tests/*.test.js` (Repo-Hauptordner).

## Struktur

- `eps-produktkonfigurator.php` – Haupt-Plugin-Datei
- `includes/` – Registry, Geräteklasse, Filter, Gerätelader (`data-devices.php`), Frontend, Testseite
- `assets/js/eps-quick-search.js` – Schnellsuche (Logik), `admin-quick-search.js` – Oberfläche der Testseite
- `data/geraete.json` – Gerätedaten aus dem SelectLine-Export (`tools/geraete-import.py`)
