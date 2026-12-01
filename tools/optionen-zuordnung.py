"""Optionsnummern je Gerät: SelectLine-Optionstexte (_EPSOPTION1–6) → Nummern des Optionskatalogs (1–69).

Im SelectLine-Export stehen die Optionen eines Geräts nur als Freitext (z. B. „Wasserkühlung EPS/WC 30 kW“).
Dieses Werkzeug ordnet jeden Text einer Katalognummer zu (eps_get_options_catalog(), options-catalog.php).

  tools/optionen-zuordnung.csv   – die Zuordnungstabelle (Text → Opt.-Nr.), eine Zeile je Text.
                                   Spalte „Opt.-Nr.“ wird übernommen (mehrere Nummern mit Leerzeichen),
                                   „Vorschlag (unsicher)“ NICHT – erst nach Prüfung in „Opt.-Nr.“ eintragen.
                                   Von Hand geänderte Zeilen bleiben beim nächsten Lauf erhalten.

Aufruf (im Repo-Hauptordner), nach neuem SelectLine-Export:
    python tools/optionen-zuordnung.py "<…>\\Stammdaten-Export"   → ergänzt neue Texte (Regeln unten), Übersicht xlsx
    python tools/geraete-import.py   "<…>\\Stammdaten-Export"   → übernimmt die Nummern nach attributes.option_numbers

Später kommen die Nummern direkt aus Weclapp (Optionsartikel 80xxxx am Gerät), dann entfällt diese Tabelle.
"""
from __future__ import annotations

import csv
import io
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

TABELLE = Path(__file__).resolve().parent / "optionen-zuordnung.csv"
SPALTEN = ["Text", "Opt.-Nr.", "Vorschlag (unsicher)", "Hinweis", "Geräte"]
KAT_ZIFFER = {"ac_dc": "2", "e_load": "3", "ac_ac": "4", "dc_dc": "5", "dc_ac": "6", "charger": "7"}

# (Muster, sichere Nummern, unsichere Nummern, Hinweis) – erste passende Regel gewinnt.
KEIN = "kein Katalogeintrag – Chef: neue Option oder weglassen?"
REGELN: list[tuple[str, tuple[int, ...], tuple[int, ...], str]] = [
    (r"^0$", (), (), "leer (0) – keine Option"),
    (r"wasserkühlung|water.?cool|EPS/WC", (1,), (), ""),
    (r"tropenschutz", (3,), (), ""),
    (r"einbaurahmen|EPS/MFR|EPS/DT-R|RM1\b", (2,), (), ""),
    (r"haltewinkel|einbauwinkel", (4,), (), ""),
    (r"19\"? ?rack\b|schranksystem|E106417", (6,), (), ""),  # nicht „Rackeinbau“
    (r"19\"?.?(ausführung|rackeinbau|montage)|EPS/F\.\.19", (), (2, 4), "19\"-Ausführung: Einbaurahmen (2) oder Halter (4)?"),
    (r"kabel|gegenstecker|netzstecker", (22,), (), ""),
    (r"device ?net|profinet", (12,), (), ""),
    (r"CAN ?Open|modbus|USB Port|seriell.*schnittstelle", (8,), (), ""),
    (r"LAN/Analog|IF KE4", (9, 11), (), ""),
    (r"ethernet", (9,), (), ""),
    (r"gateway", (16,), (), ""),
    (r"LCD Bedieneinheit|bedieneinheit", (14,), (), ""),
    (r"fernbedienung", (), (14,), "Fernbedienung = externe Bedieneinheit?"),
    (r"stromaufteilung", (19,), (), ""),
    (r"erdschlussüberwachung", (37,), (), ""),
    (r"schutzdiode", (60,), (), ""),
    (r"erweiterter? temperaturbereich|EXTEMP|F\.\.CT", (38,), (), ""),
    (r"rüttelfest", (57,), (), ""),
    (r"externe abschaltung|steuereingang deaktivieren|F\.\.RS", (41,), (), ""),
    (r"not.?aus|notabschaltung", (), (41, 40), "Not-Aus = externe Abschaltung (41) oder Ein/Aus (40)?"),
    (r"ohne manuelle bedienung", (54,), (), ""),
    (r"umpoler", (65,), (), ""),
    (r"polwender", (), (65,), "Polwender = Umpolerfunktion?"),
    (r"oszillatoreingang", (43,), (), ""),
    (r"waveplayer|arbiträr", (29,), (), ""),
    (r"ATE Ausführung", (30,), (), ""),
    (r"überlast", (68,), (), ""),
    (r"netzüberwachungsmodul|(?-i:ENS)", (53,), (), ""),
    (r"netz- und systemüberwachung|E115035", (), (52,), "Netz- und Systemüberwachungseinheit = Netz- und Anlagenschutz?"),
    (r"SD Speicherkarte", (61,), (), ""),
    (r"eingangskontrolle|F\.\.?EI", (33,), (), ""),
    (r"ausgangsfehler", (32,), (), ""),
    (r"ausgangsfrequenz|augsgangsfrequenz|frequenzbereich|^frequenz |extra ausgangsspannung|spannungsbereich|"
     r"ausgangsspannung bis|ausgangsspannung \d", (32,), (), ""),
    (r"erdfrei|galvanische trennung|F\.\.FO|trenntrafo", (46,), (), ""),
    (r"potentiometer", (39,), (), ""),
    (r"mehrfache ausgangskonfiguration|mehreren ausgängen|winkeleinstellung", (), (25,), "3-Phasen-/Mehrausgangs-Option = 3 Phasenbetrieb?"),
    (r"display|4Q Monitor", (28,), (), ""),
    (r"autotrafo", (), (32,), "Autotrafo am Ausgang = Ausgangs-Option?"),
    (r"garantie|kalibrierung|batteriesimulation|simulator|schütze|mehrkanalsystem|pulsfunktion|transfer switch|"
     r"lastmodul|anschlussbox|montageplatte|chassis|wandmontage|anlasskurve|kennlinie|DC Eingang|eingangsspannung|"
     r"eingangsfrequenz|timer|hand/auto|by-?pass|ansteuerung|sicherheitsabdeckung|schutzabdeckung|sicherheitsadapter|"
     r"leistungsschalter|kupferwinkel|USV-Ausführung|avionik|laststabilität|ohne frontplatte|tower", (), (), KEIN),
]


def zuordnen(text: str) -> tuple[list[int], list[int], str]:
    for muster, sicher, unsicher, hinweis in REGELN:
        if re.search(muster, text, re.I):
            return list(sicher), list(unsicher), hinweis
    return [], [], "keine Regel – bitte zuordnen"


def nummern(feld: str) -> list[int]:
    return [int(x) for x in re.findall(r"\d+", feld or "")]


def tabelle_lesen(pfad: Path = TABELLE) -> dict[str, dict]:
    if not pfad.exists():
        return {}
    text = pfad.read_bytes().decode("utf-8-sig")
    return {r["Text"]: r for r in csv.DictReader(io.StringIO(text), delimiter=";")}


def optionen_fuer(texte: list[str], tabelle: dict[str, dict]) -> list[int]:
    """Katalognummern eines Geräts – aus der Tabelle, sonst nur sichere Regeln."""
    ergebnis: set[int] = set()
    for t in texte:
        t = t.strip()
        if not t:
            continue
        zeile = tabelle.get(t)
        ergebnis.update(nummern(zeile["Opt.-Nr."]) if zeile else zuordnen(t)[0])
    return sorted(n for n in ergebnis if 1 <= n <= 69)


def katalog_artikel() -> dict[int, set[str]]:
    """Opt.-Nr. → Gerätetypen mit Optionsartikel, gelesen aus options-catalog.php."""
    php = (Path(__file__).resolve().parents[1] / "eps-produktkonfigurator" / "includes" / "options-catalog.php").read_text("utf-8")
    ergebnis = {}
    for nr, block in re.findall(r"\n\t\t(\d+) => array\((.*?)\n\t\t\),", php, re.S):
        ergebnis[int(nr)] = set(re.findall(r"'(\w+)' => array\( 80\d{4}", block))
    return ergebnis


def main(export: str) -> None:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from importlib import import_module
    gi = import_module("geraete-import")
    artikel = gi.csv_lesen(Path(export) / "Artikel.csv")
    texte, geraete_je_text = Counter(), defaultdict(list)
    for a in artikel:
        nr = (a.get("Artikelnummer") or "").strip()
        for i in range(1, 7):
            t = (a.get(f"_EPSOPTION{i}") or "").strip()
            if t and len(nr) == 6 and nr[0] in "234567":
                texte[t] += 1
                geraete_je_text[t].append(nr)
    alt = tabelle_lesen()
    zeilen = []
    for t, n in sorted(texte.items(), key=lambda x: (-x[1], x[0])):
        if t in alt:
            z = dict(alt[t]); z["Geräte"] = str(n)
        else:
            s, u, h = zuordnen(t)
            z = {"Text": t, "Opt.-Nr.": " ".join(map(str, s)), "Vorschlag (unsicher)": " ".join(map(str, u)),
                 "Hinweis": h, "Geräte": str(n)}
        zeilen.append(z)
    buf = io.StringIO()
    w = csv.DictWriter(buf, SPALTEN, delimiter=";", lineterminator="\n")
    w.writeheader(); w.writerows(zeilen)
    TABELLE.write_text(buf.getvalue(), encoding="utf-8-sig")
    st = Counter("zugeordnet" if z["Opt.-Nr."] else "unsicher" if z["Vorschlag (unsicher)"] else
                 "kein Katalogeintrag" if z["Hinweis"] == KEIN else "leer" if z["Text"] == "0" else "offen" for z in zeilen)
    print(f"{len(zeilen)} Optionstexte → {TABELLE.name}: {dict(st)}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
