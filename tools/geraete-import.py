"""Gerätedaten für den Produktkonfigurator aus unseren Exportdateien (SelectLine) – später aus Weclapp.

Der Onlineshop ist KEINE Quelle mehr (Entscheidung 27.11.2026). Grundlage ist genau der Artikelumfang, der nach
Weclapp umzieht:

  1. Alle aktiven SelectLine-Artikel mit neuer Nummer 2xxxxx–7xxxxx (= Artikel_200000-899999.xlsx ohne Optionen 8xxxxx)
  2. Altartikel 1xxxxx mit Nummernvorschlag (Ergebnis\\Nummernvorschlaege_429_Altartikel.xlsx) – noch Vorschlag,
     die SelectLine-Nr. bleibt bis zur Freigabe die Bestellnummer, die neue Nr. steht in meta.weclapp_nr

Davon nur Geräte (mit Ausgangsspannung/-strom/-leistung); Software, Schnittstellenmodule usw. fallen weg.
Gerätetyp = Weclapp-Nummernkreis (erste Ziffer der neuen Nr.): 2 AC/DC · 3 E-Last · 4 AC/AC · 5 DC/DC · 6 DC/AC ·
7 Ladegeräte/USV. Technische Werte aus den Datenblattfeldern der Artikel (_EPS…), englische Namen aus
Artikelfremdbezeichnung.csv.

Aufruf (im Repo-Hauptordner):
    python tools/geraete-import.py "<…>\\Stammdaten-Export"
Ausgabe: eps-produktkonfigurator/data/geraete.json (ein Gerät pro Zeile, lesbare Diffs).

Später: dieselbe Ausgabe aus Weclapp (eps_-Felder, siehe Weclapp-Feldliste.xlsx) – das Format bleibt gleich.
"""
from __future__ import annotations

import csv
import io
import json
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
_oz = __import__("optionen-zuordnung")  # Optionstexte → Katalognummern
OPTIONEN = _oz.tabelle_lesen()

ZIEL = Path(__file__).resolve().parents[1] / "eps-produktkonfigurator" / "data" / "geraete.json"
TYP = {"2": "ac_dc", "3": "e_load", "4": "ac_ac", "5": "dc_dc", "6": "dc_ac", "7": "charger"}
AC_AUSGANG = ("ac_ac", "dc_ac")
GESPERRT = re.compile(r"nicht (mehr )?verwenden|nicht mehr verfügbar", re.I)
ZAHL = r"\d+(?:[.,]\d+)?"


# ------------------------------------------------------------------------ Dateien

def csv_lesen(pfad: Path) -> list[dict]:
    text = pfad.read_bytes().decode("utf-8-sig", errors="replace")
    return list(csv.DictReader(io.StringIO(text), delimiter=";"))


def vorschlaege_lesen(pfad: Path) -> dict[str, int]:
    """Alte Nr. → vorgeschlagene neue Nr. (nur ganze Zahlen 2xxxxx–7xxxxx)."""
    if not pfad.exists():
        return {}
    try:
        import openpyxl
    except ImportError:
        print("Hinweis: openpyxl fehlt – Altartikel mit Nummernvorschlag werden übersprungen (pip install openpyxl).")
        return {}
    ws = openpyxl.load_workbook(pfad, read_only=True)["Nummernvorschläge"]
    out = {}
    for r in ws.iter_rows(min_row=5, values_only=True):
        if r and r[0] and isinstance(r[5], int) and str(r[5])[0] in TYP:
            out[str(r[0]).strip()] = r[5]
    return out


# ------------------------------------------------------------------------ Zahlen aus Datenblatttexten

def z(s: str) -> float:
    return float(s.replace(",", "."))


def zahl(feld: str) -> float | None:
    """„750,00“ → 750.0, leer/Text → None."""
    s = (feld or "").strip().replace(".", "").replace(",", ".") if re.fullmatch(r"[\d.]+,\d+", (feld or "").strip()) \
        else (feld or "").strip().replace(",", ".")
    try:
        v = float(s)
    except ValueError:
        return None
    return v if v > 0 else None


_PRAEFIX = {"k": 1e3, "K": 1e3, "M": 1e6, "m": 1e-3}


def werte(text: str, einheit: str) -> list[float]:
    """Alle Zahlen mit der Einheit (V, A, W; k/m-Präfix); Zahl ohne Einheit vor „-“/„/“ erbt sie („0-750 VDC“)."""
    t = (text or "").replace("−", "-")
    toks = [[z(m.group(1)), m.group(2), m.start(), m.end()] for m in re.finditer(r"(" + ZAHL + r")\s*([a-zA-Zµ°Ω]*)", t)]
    for i in range(len(toks) - 2, -1, -1):
        if not toks[i][1] and re.fullmatch(r"\s*(?:-|–|/|bis|to|\.\.\.?)\s*", t[toks[i][3]:toks[i + 1][2]]):
            toks[i][1] = toks[i + 1][1]
    out = []
    for w, e, _, _ in toks:
        f = 1.0
        if len(e) > 1 and e[0] in _PRAEFIX and e[1] in "VAW":
            f, e = _PRAEFIX[e[0]], e[1:]
        if einheit == "V" and e.startswith("V") and not (e.startswith("VA") and not e.startswith("VAC")):
            out.append(w * f)
        elif einheit == "A" and e.startswith("A") and not e.startswith(("App", "Ah")):
            out.append(w * f)
        elif einheit == "W" and (e.startswith("W") or (e.startswith("VA") and not e.startswith("VAC"))):
            out.append(w * f)
    return out


def spannung(text: str) -> tuple[float | None, float | None, list[float], list[list[float]]]:
    """(Umin, Umax, feste Werte, Bereiche) – „0-750 VDC“, „200/115 VAC“, „0-300 VAC“."""
    t = (text or "").replace("−", "-")
    bereiche, belegt = [], []
    for m in re.finditer(r"(" + ZAHL + r")\s*(?:V(?:AC|DC)?\s*)?(?:-|–|bis|\.\.\.)\s*(" + ZAHL + r")\s*(k?)V(?!A(?!C))", t):
        f = 1e3 if m.group(3) else 1.0
        a, b = z(m.group(1)) * f, z(m.group(2)) * f
        if a < b:
            bereiche.append([a, b])
            belegt.append((m.start(), m.end()))
    rest = "".join(" " if any(a <= i < b for a, b in belegt) else c for i, c in enumerate(t))
    fest = sorted(set(werte(rest, "V")))
    alle = fest + [x for b in bereiche for x in b]
    if not alle:
        return None, None, [], []
    return min(alle), max(alle), fest, bereiche


def bereich(text: str, einheit_re: str = "") -> list[float] | None:
    """Erster Von-Bis-Bereich mit Vorzeichen: „-25°C - 70°C“, „0-50°C“, „-20...70°C“, „0,12-40 Ohm“."""
    m = re.search(r"(-?" + ZAHL + r")\s*(?:°?C|" + (einheit_re or "x^") + r")?\s*(?:-|–|\.\.\.?|bis|to)\s*\+?(-?" + ZAHL + r")",
                  text or "")
    if not m:
        return None
    a, b = z(m.group(1)), z(m.group(2))
    return [a, b] if a < b else None


def widerstand(text: str) -> list[float] | None:
    m = re.search(r"(" + ZAHL + r")\s*(m|k)?\s*(?:Ohm|Ω)?\s*(?:-|–|\.\.\.?|bis)\s*(" + ZAHL + r")\s*(m|k)?\s*(?:Ohm|Ω)",
                  text or "", re.I)
    if not m:
        return None
    f = {"m": 1e-3, "k": 1e3, None: 1.0}
    a = z(m.group(1)) * f[(m.group(2) or "").lower() or None]
    b = z(m.group(3)) * f[(m.group(4) or "").lower() or None]
    return [a, b] if a < b else None


def frequenzen(text: str) -> tuple[list[float], list[list[float]]]:
    """„50/60Hz“ → [50, 60] · „45-120Hz“ → Bereich · „40-80,400H“ → Bereich 40-80 + 400."""
    t = (text or "").replace("H ", "Hz ")
    fest, bereiche = [], []
    for m in re.finditer(r"(" + ZAHL + r")\s*(?:Hz)?\s*(?:-|–|bis|\.\.\.?)\s*(" + ZAHL + r")", t):
        a, b = z(m.group(1)), z(m.group(2))
        if a < b:
            bereiche.append([a, b])
    rest = re.sub(ZAHL + r"\s*(?:Hz)?\s*(?:-|–|bis|\.\.\.?)\s*" + ZAHL, " ", t)
    fest = sorted(set(z(x) for x in re.findall(ZAHL, rest) if 10 <= z(x) <= 2000))
    return fest, bereiche


# ------------------------------------------------------------------------ Merkmale → Registry-Keys

def anzeige(t: str) -> str | None:
    s = (t or "").lower()
    if not s or s.startswith(("opt", "option")):
        return None
    if s in ("./.", "-", "keine", "ohne", "none"):
        return "none"
    if "touch" in s and "display" in s:
        return "tft_touch_display"
    if "touch" in s:
        return "tft_touch_panel"
    if "tft" in s:
        return "tft"
    if re.search(r"lcd|led|digital|vfd", s):
        return "lcd_led"
    return None


def kuehlung(t: str) -> str | None:
    s = (t or "").lower()
    if not s:
        return None
    if re.search(r"opt\.?\s*wc|option\s*wc|opt.*wasser", s):
        return "water_cooling_option"
    if "wasser" in s or "water" in s:
        return "water"
    if "konvektion" in s or "convection" in s:
        return "convection"
    if "lüfter" in s or "luft" in s or "fan" in s:
        return "fan"
    return None


def bauform(t: str) -> str | None:
    s = (t or "").lower()
    for muster, key in ((r"19|9,5 ?zoll|inch|rack", "rack_19"), (r"schrank|cabinet|freistehend", "cabinet"),
                        (r"einbau|built", "built_in"), (r"desktop|tisch", "desktop"), (r"tower", "tower"),
                        (r"din|hutschiene", "din_rail")):
        if re.search(muster, s):
            return key
    return None


def parallel(t: str) -> str | None:
    s = (t or "").lower()
    if not s:
        return None
    if "master" in s:
        return "master_slave"
    if s.startswith("standard"):
        return "standard"
    if s.startswith("opt"):
        return "option"
    if re.search(r"nein|nicht|^-$|\./\.", s):
        return "not_available"
    return None


def betriebsarten(t: str) -> list[str]:
    out = []
    for teil in re.split(r"[.,;/\s]+", (t or "").upper()):
        key = {"CV": "cv", "CC": "cc", "CP": "cp", "CR": "cr", "CC+-": "cc_pm", "CC±": "cc_pm"}.get(teil)
        if key and key not in out:
            out.append(key)
    return out


def ja(t: str) -> bool:
    s = (t or "").strip().lower()
    return bool(s) and not s.startswith(("opt", "nein", "-", "./.", "auf anfrage")) and s not in ("no", "none")


# ------------------------------------------------------------------------ Gerät

def geraet(a: dict, typ: str, en: dict, weclapp_nr: int | None) -> dict | None:
    g = lambda k: (a.get(k) or "").strip()  # noqa: E731
    last = typ == "e_load"
    u_text = g("_EPSAUSGANGSSPANNUNG0") or (g("_EPSEINGANGSSPANNUNG") if last else "")
    umin, umax, u_fest, u_bereiche = spannung(u_text)
    u1 = zahl(g("_EPSAUSGANGSSPANNUNG1"))
    if umax is None and u1:
        umin, umax = 0.0, u1
    i_text = g("_EPSAUSGANGSSTROM0") or (g("_EPSEINGANGSSTROM") if last else "")
    i_werte = werte(i_text, "A")
    i_feld = zahl(g("_EPSAUSGANGSSTROM1"))
    imax = max(i_werte + ([i_feld] if i_feld else [])) if (i_werte or i_feld) else None   # größerer Wert aus Text/Zahlenfeld
    p_text = g("_EPSAUSGANGSLEISTUNG0") or (g("_EPSEINGANGSLEISTUNG0") if last else "")
    p_werte = werte(re.sub(ZAHL + r"\s*k?(?:VA|W)\s*,?\s*1\s*min", "", p_text), "W")
    pmax = zahl(g("_EPSAUSGANGSLEISTUNG")) or (max(p_werte) if p_werte else None)
    if umax is None and imax is None and pmax is None:
        return None                                    # kein Gerät (Software, Modul, Zubehör …)

    ac = typ in AC_AUSGANG or (bool(re.search(r"VAC|V AC", u_text)) and "VDC" not in u_text)
    kanaele = 1
    m = re.search(r"\b([23])\s*x\s*\d", i_text) or re.search(r"\b(\d)x\d", g("Bezeichnung"))
    if m:
        kanaele = int(m.group(1))
    elif re.search(r"triple|3-fach", g("Bezeichnung") + " " + g("Zusatz"), re.I):
        kanaele = 3
    elif ac and re.search(r"3\s*ph|3x|3~|L-L|\+N|L1,\s*L2", u_text, re.I):
        kanaele = 3                                    # Drehstrom: Leistung verteilt sich auf 3 Phasen

    attr: dict = {}
    if umax is not None:
        attr["output_voltage"] = [umin if umin is not None else umax, umax]
    if imax is not None:
        attr["output_current"] = imax
    if pmax is not None:
        attr["output_power"] = pmax
    netz = g("_EPSNETZANSCHLUSS") if (last or g("_EPSNETZANSCHLUSS")) else g("_EPSEINGANGSSPANNUNG")
    e_min, e_max, _, _ = spannung(netz)
    if e_min is not None:
        attr["input_voltage"] = [e_min, e_max]
    temp = bereich(g("_EPSBETRIEBSTEMPDE"))
    if temp:
        attr["operating_temp"] = temp
    if last:
        r = widerstand(g("_EPSWIDERSTANDBER1"))
        if r:
            attr["resistance_range"] = r
    for key, wert in (("display", anzeige(g("_EPSANZEIGEDE"))), ("cooling", kuehlung(g("_EPSKUEHLUNGDE"))),
                      ("form_factor", bauform(g("_EPSBAUFORMDE"))), ("parallel_operation", parallel(g("_EPSPARALLELSCHALTDE")))):
        if wert:
            attr[key] = wert
    f_fest, f_bereiche = frequenzen(g("_EPSAUSGANGSFREQUENZ"))
    if typ in AC_AUSGANG and (f_fest or f_bereiche):
        attr["output_frequency"] = [k for k, hz in (("hz_50", 50), ("hz_60", 60), ("hz_400", 400))
                                    if hz in f_fest or any(a_ <= hz <= b_ for a_, b_ in f_bereiche)]
        if not attr["output_frequency"]:
            del attr["output_frequency"]
    if g("_EPSFUNKTIONSGENDE"):
        attr["function_generator"] = ja(g("_EPSFUNKTIONSGENDE"))
    name_zusatz = g("Bezeichnung") + " " + g("Zusatz")
    attr["mains_regeneration"] = g("_EPSNETZRUECKSPEISUNG").lower().startswith("standard") or bool(
        re.search(r"netzrückspeisung|rückspeisend|regenerativ", name_zusatz, re.I))
    attr["bidirectional"] = g("_EPSBETRIEBSEIGENSCHAFTDE").lower().startswith("bidirek") or bool(
        re.search(r"bidirektional|bidirectional", name_zusatz, re.I))
    modi = betriebsarten(g("_EPSBETRIEBSARTEN"))
    if modi:
        attr["operating_modes"] = modi

    optionen = " ".join(g(f"_EPSOPTION{i}") for i in range(1, 7))
    option_nrn = _oz.optionen_fuer([g(f"_EPSOPTION{i}") for i in range(1, 7)], OPTIONEN)
    if option_nrn:
        attr["option_numbers"] = option_nrn
    # Wasserkühlung als Option (Opt.-Nr. 1), im Feld Kühlung steht aber nur „Lüfter“ → Filterwert angleichen
    if 1 in option_nrn and attr.get("cooling") == "fan":
        attr["cooling"] = "water_cooling_option"
    kuehl = attr.get("cooling", "")
    wasser = "ja" if kuehl == "water" or re.search(r"-WC\b", g("Bezeichnung")) else (
        "option" if kuehl == "water_cooling_option" or re.search(r"wasserkühlung|water.?cool", optionen, re.I) else "")
    name_de = (g("Bezeichnung") + " " + g("Zusatz")).strip()
    name_en = ((en.get("Bezeichnung") or g("Bezeichnung")).strip() + " " + (en.get("Zusatz") or "").strip()).strip()
    return {
        "sku": g("Artikelnummer"),
        "name_de": name_de,
        "name_en": name_en or name_de,
        "category": g("Artikelgruppe"),
        "device_type": typ,
        "voltage_min": attr.get("output_voltage", [0, 0])[0],
        "voltage_max": attr.get("output_voltage", [0, 0])[1],
        "current_max": imax or 0.0,
        "power_max": pmax or 0.0,
        "attributes": attr,
        "meta": {
            "source": "selectline",
            "power_rule": "max",
            "channels": kanaele,
            "ac": ac,
            "u_fixed": u_fest,
            "u_ranges": u_bereiche,
            "parallel": attr.get("parallel_operation") in ("master_slave", "standard"),
            "parallel_max": None,
            "series": g("_EPSREIHENSCHALTUNGDE").lower().startswith("standard"),
            "derived_from_name": "",
            "f_fixed": f_fest,
            "f_ranges": f_bereiche,
            "f_option": [],
            "water": wasser,
            "weclapp_nr": str(weclapp_nr or g("Artikelnummer")),
            "number_status": "vorschlag" if weclapp_nr else "",
            "texts": {"voltage": u_text, "current": i_text, "power": p_text, "form": g("_EPSBAUFORMDE")},
            "pdf_url": "",
            "shop_url": "",
        },
    }


def einlesen(export: Path) -> tuple[list[dict], dict]:
    artikel = csv_lesen(export / "Artikel.csv")
    en = {f["Artikelnummer"]: f for f in csv_lesen(export / "Artikelfremdbezeichnung.csv") if f.get("Sprache") == "E"} \
        if (export / "Artikelfremdbezeichnung.csv").exists() else {}
    vorschlag = vorschlaege_lesen(export / "Ergebnis" / "Nummernvorschlaege_429_Altartikel.xlsx")
    geraete, statistik = [], Counter()
    for a in artikel:
        nr = (a.get("Artikelnummer") or "").strip()
        if (a.get("Inaktiv") or "").strip() or GESPERRT.search(a.get("Bezeichnung", "") + " " + a.get("Zusatz", "")):
            continue
        neu = nr if len(nr) == 6 and nr[0] in TYP else None
        alt = vorschlag.get(nr)
        if not neu and not alt:
            continue
        typ = TYP[(neu or str(alt))[0]]
        d = geraet(a, typ, en.get(nr, {}), alt)
        if d is None:
            statistik["kein Gerät (ohne U/I/P)"] += 1
            continue
        statistik["Altartikel mit Nummernvorschlag" if alt else "neue Nummer"] += 1
        geraete.append(d)
    geraete.sort(key=lambda d: d["sku"])
    return geraete, statistik


def main(export: str) -> None:
    pfad = Path(export)
    geraete, statistik = einlesen(pfad)
    stand = datetime.fromtimestamp((pfad / "Artikel.csv").stat().st_mtime).strftime("%Y-%m-%dT%H:%M")
    kopf = json.dumps({"source": "SelectLine-Export (Stammdaten-Export)", "stand": stand, "count": len(geraete)},
                      ensure_ascii=False)
    zeilen = ",\n".join(json.dumps(g, ensure_ascii=False, separators=(",", ":")) for g in geraete)
    ZIEL.parent.mkdir(parents=True, exist_ok=True)
    ZIEL.write_text(kopf[:-1] + ',\n"devices":[\n' + zeilen + "\n]}\n", encoding="utf-8")
    print(f"{len(geraete)} Geräte → {ZIEL}  (Stand Artikel.csv {stand})")
    for k, v in statistik.items():
        print(f"  {k}: {v}")
    for typ, n in sorted(Counter(g["device_type"] for g in geraete).items()):
        print(f"  {typ}: {n}")
    felder = Counter(k for g in geraete for k in g["attributes"])
    print("  Werte je Filter: " + ", ".join(f"{k} {v}" for k, v in sorted(felder.items())))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1])
