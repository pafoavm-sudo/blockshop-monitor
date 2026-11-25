#!/usr/bin/env python3
"""
Sledovanie skladových zásob na blockshop.cz.

Každé spustenie (každú hodinu):
  1. stiahne všetky produkty z hlavných kategórií (rovnaká AJAX požiadavka ako „Načíst více produktů"),
  2. pri produktoch s variantmi otvorí detail a načíta zásoby jednotlivých variantov,
  3. postupne dopĺňa parametre z detailu (číslo setu, počet dielov, vek, výrobca, cena bez DPH…),
  4. porovná stav s minulým behom (data/stav.json) a každú zmenu zapíše do data/zmeny.csv,
  5. uloží aktuálny stav (data/stav.csv), hodinový súhrn (data/suhrn.csv) a podklad pre prehľad (data/prehlad.json),
  6. voliteľne pošle upozornenie na Telegram a/alebo e-mail.

Raz denne navyše prejde všetky podkategórie (zaradenie produktov), uloží zoznam
„nejprodávanější produkty" z každej kategórie (data/najpredavanejsie.csv) a poradie
produktov od najnovšieho (data/kategorie.json). FULL=1 to vynúti hneď.

Konfigurácia cez premenné prostredia (všetky sú voliteľné):
  TELEGRAM_TOKEN, TELEGRAM_CHAT_ID        – upozornenia na Telegram
  SMTP_HOST, SMTP_PORT, SMTP_USER,
  SMTP_PASSWORD, MAIL_TO                  – upozornenia e-mailom
  NOTIFY_QTY_CHANGES=1                    – upozorňovať aj na každú zmenu počtu kusov
                                            (predvolene len: vypredané / znova skladom / nové / zmiznuté / cena)
"""

from __future__ import annotations

import csv
import json
import os
import re
import smtplib
import sys
import time
from datetime import datetime, timedelta
from email.message import EmailMessage
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

BASE = "https://www.blockshop.cz"
DATA = Path(__file__).resolve().parent / "data"
STATE_JSON = DATA / "stav.json"
STATE_CSV = DATA / "stav.csv"
CHANGES_CSV = DATA / "zmeny.csv"
SUMMARY_CSV = DATA / "suhrn.csv"
OVERVIEW_JSON = DATA / "prehlad.json"  # podklad pre prehľad (dashboard)
OVERVIEW_DAYS = 60                     # koľko dní zmien dať do prehlad.json
TZ = ZoneInfo("Europe/Bratislava")
FALLBACK_CATEGORIES = ["8", "9", "10"]  # Mould King, Další stavebnice, Hračky
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    "Accept-Language": "cs,sk;q=0.9",
}

QTY_RE = re.compile(r"\((\d+)\s*(?:ks|kus\w*)?\.?\s*\)")


# ---------------------------------------------------------------- parsovanie

def clean(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\xa0", " ")).strip()


def parse_availability(text: str) -> tuple[str, int | None]:
    """'Skladem-ihned k odeslání (3 ks)' -> ('Skladem-ihned k odeslání', 3); 'Vyprodáno' -> ('Vyprodáno', 0)."""
    t = clean(text)
    m = QTY_RE.search(t)
    status = clean(QTY_RE.sub("", t))
    if m:
        return status, int(m.group(1))
    if re.search(r"vyprod", t, re.I):
        return status, 0
    return status, None


def parse_price(text: str) -> int | None:
    t = clean(text)
    m = re.search(r"(\d[\d ]*)(?:,\d+)?\s*Kč", t)
    return int(m.group(1).replace(" ", "")) if m else None


def card_name(card) -> str:
    for sel in (".name a", ".name", "h3", "a[title]"):
        el = card.select_one(sel)
        if el:
            name = clean(el.get("title") or el.get_text())
            if name:
                return name
    img = card.select_one("img[title]")
    return clean(img["title"]) if img else ""


def parse_category_html(html: str) -> list[dict]:
    """Produktové karty z odpovede /ajax/get_category_products.php."""
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for card in soup.select(".product-card"):
        a = card.select_one("a[href]")
        if not a:
            continue
        url = a["href"]
        av_el = card.select_one(".availability")
        av_text = clean(av_el.get_text()) if av_el else ""
        price_el = card.select_one(".price")
        # Produkty s variantmi nemajú vo výpise stav (alebo majú „Produkt obsahuje varianty").
        has_variants = (not av_text) or "variant" in av_text.lower()
        status, qty = ("", None) if has_variants else parse_availability(av_text)
        out.append({
            "url": url,
            "name": card_name(card),
            "price": parse_price(price_el.get_text() if price_el else card.get_text()),
            "status": status,
            "qty": qty,
            "has_variants": has_variants,
        })
    return out


def parse_variants_html(html: str, parent_name: str) -> list[dict]:
    """Varianty z detailu produktu (blok .row.variants)."""
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for card in soup.select(".row.variants .product"):
        a = card.select_one(".name a[href]") or card.select_one("a[href]")
        av_el = card.select_one(".availability")
        if not a or not av_el:
            continue
        vname = clean(a.get_text()).removeprefix("Varianta:").strip()
        status, qty = parse_availability(av_el.get_text())
        price_el = card.select_one(".price")
        out.append({
            "url": a["href"],
            "name": f"{parent_name} – {vname}" if parent_name else vname,
            "price": parse_price(price_el.get_text()) if price_el else None,
            "status": status,
            "qty": qty,
        })
    return out


# ---------------------------------------------------------------- parametre z detailu produktu

PARAM_MAP = {  # názov v tabuľke parametrov -> pole v prehlad.json
    "katalogové číslo": "cislo_setu",
    "ean": "ean",
    "výrobce": "vyrobca",
    "cena bez dph": "cena_bez_dph",
    "počet dílů": "pocet_dielov",
    "počet figurek": "figurky",
    "doporučený věk": "vek",
    "r/c ovládání": "rc",
    "hmotnost balení": "hmotnost_g",
    "rozměr po sestavení": "rozmer",
    "běžná cena": "bezna_cena",
    "obtížnost sestavení": "obtiaznost",
    "měřítko": "mierka",
}


def parse_detail_html(html: str) -> dict:
    """Tabuľka parametrov a pôvodná cena z detailu produktu."""
    soup = BeautifulSoup(html, "html.parser")
    params: dict[str, str] = {}
    for tr in soup.select("table tr"):
        cells = tr.find_all(["td", "th"], recursive=False)
        if len(cells) != 2:
            continue
        key, val = clean(cells[0].get_text()).rstrip(":").strip(), clean(cells[1].get_text())
        if key and val and val != "Zobrazit" and len(key) < 60 and key not in params:
            params[key] = val
    out: dict = {"params": params}
    for k, v in params.items():
        field = PARAM_MAP.get(k.lower())
        if not field:
            continue
        if field in ("pocet_dielov", "figurky", "hmotnost_g"):
            m = re.search(r"\d[\d ]*", v)
            out[field] = int(m.group(0).replace(" ", "")) if m else None
        elif field == "bezna_cena":
            out[field] = parse_price(v if "Kč" in v else v + " Kč")
        elif field == "cena_bez_dph":
            m = re.search(r"(\d[\d ]*)(?:,(\d+))?", v)
            out[field] = float(m.group(1).replace(" ", "") + "." + (m.group(2) or "0")) if m else None
        else:
            out[field] = v
    std = soup.select_one(".product_detail_standard_price")
    out["povodna_cena"] = parse_price(std.get_text()) if std and clean(std.get_text()) else None
    return out


def parse_bestsellers(html: str) -> list[dict]:
    """Blok „nejprodávanější produkty" na stránke kategórie (poradie od 1)."""
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for i, card in enumerate(soup.select(".most-sold-products-in-cat"), 1):
        a = card.select_one("a[href]")
        if a:
            out.append({"poradie": i, "url": a["href"], "nazov": card_name(card)})
    return out


# ---------------------------------------------------------------- sťahovanie

SLEEP = 0.4
PAGE_SIZE = 48
DAILY_EVERY_H = 20        # ako často znova prejsť všetky kategórie, najpredávanejšie a poradie novosti
DETAILS_PER_RUN = 60      # koľko detailov produktov načítať za jeden beh
DETAILS_MAX_AGE_D = 14    # po koľkých dňoch parametre produktu obnoviť
CATS_JSON = DATA / "kategorie.json"
DETAILS_JSON = DATA / "detaily.json"
BESTSELLERS_CSV = DATA / "najpredavanejsie.csv"


def request(s: requests.Session, method: str, url: str, tries: int = 4, **kw) -> requests.Response:
    for i in range(tries):
        try:
            r = s.request(method, url, timeout=60, **kw)
            r.raise_for_status()
            return r
        except requests.RequestException as e:
            print(f"  ! {method} {url} pokus {i + 1}/{tries}: {e}", file=sys.stderr)
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))
    raise AssertionError


def new_session() -> requests.Session:
    s = requests.Session()
    s.headers.update(HEADERS)
    # Počty kusov e-shop ukazuje len v rámci relácie (cookie PHPSESSID),
    # preto najprv navštívime úvodnú stránku.
    request(s, "GET", BASE + "/")
    print(f"relácia: {'PHPSESSID' in s.cookies}")
    return s


def fetch_category(s: requests.Session, cat_id: str, cat_url: str, order_by: str = "") -> list[dict]:
    """Všetky produkty kategórie, v poradí, v akom ich e-shop vráti.

    Rovnaká požiadavka, akú posiela tlačidlo „Načíst více produktů".
    """
    headers = {
        "X-Requested-With": "XMLHttpRequest",
        "Origin": BASE,
        "Referer": cat_url,
        "Accept": "*/*",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    }
    seen: dict[str, dict] = {}
    for page in range(1, 60):
        data = {
            "p_price_from": 0, "p_price_to": 1_000_000, "p_price_filter": 0,
            "p_price_currency": "", "order_by": order_by, "product_count": PAGE_SIZE,
            "page": page, "display_type": "grid", "c": cat_id, "show_more_products_btn": 1,
        }
        r = request(s, "POST", BASE + "/ajax/get_category_products.php", data=data, headers=headers)
        items = parse_category_html(r.text)
        fresh = [p for p in items if p["url"] not in seen]
        for p in fresh:
            seen[p["url"]] = p
        if not fresh:
            break
        time.sleep(SLEEP)
    print(f"  kategória {cat_id}{' ' + order_by if order_by else ''}: {len(seen)} produktov")
    return list(seen.values())


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def daily_refresh(s: requests.Session, now: str) -> dict:
    """Raz denne: zoznam kategórií, zaradenie produktov, najpredávanejšie a poradie novosti."""
    skip = re.compile(r"/page/|/manufacturer/|mapa-webu|product_compare|clanky|kontakt|[#?]")
    html = request(s, "GET", BASE + "/mapa-webu").text
    links: dict[str, str] = {}
    for a in BeautifulSoup(html, "html.parser").select("a[href]"):
        href, name = a["href"], clean(a.get_text())
        if href.startswith("/"):
            href = BASE + href
        if name and href.startswith(BASE + "/") and href != BASE + "/" and not skip.search(href):
            links.setdefault(href, name)

    cats: dict[str, dict] = {}
    bestsellers: list[dict] = []
    for url, name in links.items():
        time.sleep(SLEEP)
        try:
            page = request(s, "GET", url, tries=2, headers={"Referer": BASE + "/mapa-webu"}).text
        except requests.RequestException:
            continue
        inp = BeautifulSoup(page, "html.parser").select_one('input[name="c"]')
        if not inp or not inp.get("value", "").isdigit() or inp["value"] in cats:
            continue
        cid = inp["value"]
        top = bool(re.fullmatch(re.escape(BASE) + r"/category/[^/]+/\d+", url))
        cats[cid] = {"id": cid, "name": name, "url": url, "top": top}
        for b in parse_bestsellers(page):
            bestsellers.append({"datum": now[:10], "kategoria": name, **b})
    if not any(c["top"] for c in cats.values()):
        raise RuntimeError("Na mape webu som nenašiel hlavné kategórie.")

    product_cats: dict[str, list[str]] = {}
    product_top: dict[str, str] = {}
    novost: dict[str, int] = {}
    covered: set[str] = set()
    extra: list[str] = []
    for c in sorted(cats.values(), key=lambda c: (not c["top"], int(c["id"]))):
        items = fetch_category(s, c["id"], c["url"])
        urls = [p["url"] for p in items]
        if c["top"]:
            covered.update(urls)
            for u in urls:
                product_top.setdefault(u, c["name"])
            # poradie od najnovšieho (1 = naposledy pridaný do ponuky)
            for i, p in enumerate(fetch_category(s, c["id"], c["url"], order_by="date_desc"), 1):
                novost.setdefault(p["url"], i)
        else:
            for u in urls:
                product_cats.setdefault(u, [])
                if c["name"] not in product_cats[u]:
                    product_cats[u].append(c["name"])
            if any(u not in covered for u in urls):
                extra.append(c["id"])
                covered.update(urls)
        time.sleep(SLEEP)

    new_file = not BESTSELLERS_CSV.exists()
    with BESTSELLERS_CSV.open("a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        if new_file:
            w.writerow(["datum", "kategoria", "poradie", "nazov", "url"])
        for b in bestsellers:
            w.writerow([b["datum"], b["kategoria"], b["poradie"], b["nazov"], BASE + b["url"]])

    cache = {"aktualizovane": now, "kategorie": list(cats.values()), "extra": extra,
             "produkt_kategorie": product_cats, "produkt_hlavna": product_top, "novost": novost}
    CATS_JSON.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"denná aktualizácia: {len(cats)} kategórií, {len(bestsellers)} najpredávanejších, "
          f"poradie novosti pri {len(novost)} produktoch")
    return cache


def scrape(now: str) -> dict[str, dict]:
    s = new_session()
    cache = load_json(CATS_JSON, {})
    last = cache.get("aktualizovane", "")
    due = (not last or os.getenv("FULL") == "1" or
           datetime.now(TZ) - datetime.strptime(last, "%Y-%m-%d %H:%M").replace(tzinfo=TZ)
           > timedelta(hours=DAILY_EVERY_H))
    if due:
        try:
            cache = daily_refresh(s, now)
        except (requests.RequestException, RuntimeError) as e:
            print(f"! denná aktualizácia zlyhala, použijem uloženú: {e}", file=sys.stderr)
    cats = cache.get("kategorie") or [{"id": c, "name": "", "url": f"{BASE}/category/x/{c}", "top": True}
                                      for c in FALLBACK_CATEGORIES]
    hourly = [c for c in cats if c["top"] or c["id"] in cache.get("extra", [])]

    products: dict[str, dict] = {}
    for c in hourly:
        for p in fetch_category(s, c["id"], c["url"]):
            products.setdefault(p["url"], p)
        time.sleep(SLEEP)
    print(f"produktov vo výpisoch: {len(products)}")

    details = load_json(DETAILS_JSON, {})
    pc, ptop = cache.get("produkt_kategorie", {}), cache.get("produkt_hlavna", {})
    result: dict[str, dict] = {}
    for url, p in products.items():
        p["top"], p["categories"], p["parent"] = ptop.get(url, ""), pc.get(url, []), url
        if p.pop("has_variants", False):
            time.sleep(SLEEP)
            try:
                html = request(s, "GET", BASE + url).text
                details[url] = {**parse_detail_html(html), "nacitane": now}
                variants = parse_variants_html(html, p["name"])
            except requests.RequestException as e:
                print(f"! detail {url}: {e}", file=sys.stderr)
                variants = []
            if variants:
                for v in variants:
                    result[v["url"]] = {**v, "top": p["top"], "categories": p["categories"], "parent": url}
                continue
        result[url] = p

    # parametre produktov dopĺňame postupne (najprv chýbajúce, potom najstaršie)
    limit = datetime.now(TZ) - timedelta(days=DETAILS_MAX_AGE_D)
    todo = sorted((u for u in products if u not in details or
                   details[u].get("nacitane", "") < limit.strftime("%Y-%m-%d %H:%M")),
                  key=lambda u: (u in details, details.get(u, {}).get("nacitane", "")))
    for url in todo[:DETAILS_PER_RUN]:
        time.sleep(SLEEP)
        try:
            details[url] = {**parse_detail_html(request(s, "GET", BASE + url, tries=2).text), "nacitane": now}
        except requests.RequestException as e:
            print(f"! detail {url}: {e}", file=sys.stderr)
    DETAILS_JSON.write_text(json.dumps(details, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    print(f"parametre: {sum(1 for u in products if u in details)}/{len(products)} produktov, "
          f"načítané teraz {min(len(todo), DETAILS_PER_RUN)}")

    in_stock = [p for p in result.values() if p["status"].lower().startswith("sklad")]
    with_qty = [p for p in in_stock if p["qty"] is not None]
    if in_stock and not with_qty:
        raise RuntimeError("E-shop nevrátil počty kusov – zmenil sa web alebo spôsob relácie.")
    if len(result) < 50:
        raise RuntimeError(f"Načítaných len {len(result)} položiek – niečo je zle, stav neprepisujem.")
    return result


# ---------------------------------------------------------------- porovnanie

def qty_label(q) -> str:
    return "?" if q is None else str(q)


def diff(old: dict, new: dict) -> list[dict]:
    changes = []

    def add(kind, p, before, after):
        changes.append({"typ": kind, "nazov": p["name"], "url": BASE + p["url"],
                        "pred": before, "po": after})

    for url, p in new.items():
        o = old.get(url)
        if o is None:
            add("novy", p, "", f"{p['status']} ({qty_label(p['qty'])} ks)")
            continue
        oq, nq = o.get("qty"), p.get("qty")
        was_in = bool(oq) or (oq is None and o["status"].lower().startswith("sklad"))
        is_in = bool(nq) or (nq is None and p["status"].lower().startswith("sklad"))
        if was_in and not is_in:
            add("vypredane", p, qty_label(oq), qty_label(nq))
        elif not was_in and is_in:
            add("znova_skladom", p, qty_label(oq), qty_label(nq))
        elif oq != nq:
            add("pocet_ks", p, qty_label(oq), qty_label(nq))
        elif o["status"] != p["status"]:
            add("stav", p, o["status"], p["status"])
        if o.get("price") and p.get("price") and o["price"] != p["price"]:
            add("cena", p, o["price"], p["price"])
    for url, o in old.items():
        if url not in new:
            add("zmizol", o, f"{o['status']} ({qty_label(o.get('qty'))} ks)", "")
    return changes


# ---------------------------------------------------------------- ukladanie

def summarize(state: dict) -> dict:
    items = list(state.values())
    return {
        "poloziek": len(items),
        "skladom": sum(1 for p in items if p["qty"] or (p["qty"] is None and p["status"].lower().startswith("sklad"))),
        "vypredane": sum(1 for p in items if p["qty"] == 0),
        "ks_spolu": sum(p["qty"] or 0 for p in items),
        "hodnota_kc": sum((p["qty"] or 0) * (p.get("price") or 0) for p in items),
    }


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f, delimiter=";"))


def save(state: dict, changes: list[dict], now: str) -> None:
    DATA.mkdir(exist_ok=True)
    STATE_JSON.write_text(json.dumps(state, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    details = load_json(DETAILS_JSON, {})
    novost = load_json(CATS_JSON, {}).get("novost", {})

    products = []
    for p in sorted(state.values(), key=lambda x: x["name"].lower()):
        d = details.get(p.get("parent") or p["url"], {})
        products.append({
            "nazov": p["name"], "stav": p["status"], "ks": p["qty"], "cena_kc": p.get("price"),
            "hodnota_kc": (p["qty"] or 0) * (p.get("price") or 0) if p["qty"] is not None else None,
            "kategoria": p.get("top", ""), "podkategorie": " | ".join(p.get("categories", [])),
            "variant": "/variant/" in p["url"], "url": BASE + p["url"],
            "produkt_url": BASE + (p.get("parent") or p["url"]),
            "prvy_vyskyt": p.get("first_seen", ""),
            "poradie_novosti": novost.get(p.get("parent") or p["url"]),
            **{f: d.get(f) for f in ("cislo_setu", "vyrobca", "pocet_dielov", "figurky", "vek", "rc",
                                     "cena_bez_dph", "povodna_cena", "bezna_cena", "obtiaznost", "mierka",
                                     "hmotnost_g", "rozmer", "ean")},
            "aktualizovane": now,
        })
    cols = ["nazov", "stav", "ks", "cena_kc", "hodnota_kc", "kategoria", "podkategorie", "cislo_setu",
            "vyrobca", "pocet_dielov", "vek", "rc", "cena_bez_dph", "povodna_cena", "poradie_novosti",
            "prvy_vyskyt", "url", "aktualizovane"]
    with STATE_CSV.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(cols)
        for r in products:
            w.writerow(["" if r[c] is None else r[c] for c in cols])

    new_file = not CHANGES_CSV.exists()
    with CHANGES_CSV.open("a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        if new_file:
            w.writerow(["cas", "typ", "nazov", "pred", "po", "url"])
        for c in changes:
            w.writerow([now, c["typ"], c["nazov"], c["pred"], c["po"], c["url"]])

    summary = {"cas": now, **summarize(state)}
    new_file = not SUMMARY_CSV.exists()
    with SUMMARY_CSV.open("a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        if new_file:
            w.writerow(list(summary))
        w.writerow(list(summary.values()))

    write_overview(now, products)


QTY_TYPES = ("pocet_ks", "vypredane", "znova_skladom")  # zmeny, pri ktorých pred/po sú kusy (nie cena)


def write_overview(now: str, products: list[dict] | None = None) -> None:
    """data/prehlad.json – podklad pre prehľad (dashboard)."""
    if products is None:
        products = load_json(OVERVIEW_JSON, {}).get("produkty", [])

    def num(v):
        return int(v) if str(v).lstrip("-").isdigit() else None

    since = (datetime.now(TZ) - timedelta(days=OVERVIEW_DAYS)).strftime("%Y-%m-%d %H:%M")
    zmeny = []
    for c in read_csv(CHANGES_CSV):
        if c["cas"] < since:
            continue
        qty = c["typ"] in QTY_TYPES
        zmeny.append({**c, "pred_ks": num(c["pred"]) if qty else None, "po_ks": num(c["po"]) if qty else None,
                      "pred_cena": num(c["pred"]) if c["typ"] == "cena" else None,
                      "po_cena": num(c["po"]) if c["typ"] == "cena" else None})
    suhrn = [{k: (v if k == "cas" else num(v)) for k, v in r.items()} for r in read_csv(SUMMARY_CSV)]
    top = [{**b, "poradie": num(b["poradie"])} for b in read_csv(BESTSELLERS_CSV) if b["datum"] >= since[:10]]
    OVERVIEW_JSON.write_text(json.dumps({
        "aktualizovane": now, "produkty": products, "zmeny": zmeny, "suhrn": suhrn,
        "najpredavanejsie": top,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


# ---------------------------------------------------------------- upozornenia

LABELS = {
    "znova_skladom": "✅ Znova skladom",
    "vypredane": "❌ Vypredané",
    "novy": "🆕 Nový produkt",
    "zmizol": "🗑️ Zmizol z e-shopu",
    "cena": "💰 Zmena ceny",
    "pocet_ks": "📦 Zmena počtu kusov",
    "stav": "ℹ️ Zmena stavu",
}


def format_message(changes: list[dict]) -> str | None:
    notify_qty = os.getenv("NOTIFY_QTY_CHANGES") == "1"
    shown = [c for c in changes if notify_qty or c["typ"] not in ("pocet_ks",)]
    if not shown:
        return None
    lines = ["Blockshop – zmeny na sklade"]
    for kind, label in LABELS.items():
        group = [c for c in shown if c["typ"] == kind]
        if not group:
            continue
        lines.append(f"\n{label} ({len(group)}):")
        for c in group[:40]:
            arrow = f": {c['pred']} → {c['po']}" if c["pred"] != "" and c["po"] != "" else ""
            lines.append(f"• {c['nazov']}{arrow}\n  {c['url']}")
        if len(group) > 40:
            lines.append(f"… a ďalších {len(group) - 40}")
    return "\n".join(lines)


def send_telegram(text: str) -> None:
    token, chat = os.getenv("TELEGRAM_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    if not (token and chat):
        return
    for i in range(0, len(text), 3900):  # limit správy je 4096 znakov
        requests.post(f"https://api.telegram.org/bot{token}/sendMessage",
                      data={"chat_id": chat, "text": text[i:i + 3900],
                            "disable_web_page_preview": "true"},
                      timeout=30).raise_for_status()


def send_email(text: str) -> None:
    host, to = os.getenv("SMTP_HOST"), os.getenv("MAIL_TO")
    if not (host and to):
        return
    msg = EmailMessage()
    msg["Subject"] = "Blockshop – zmeny na sklade"
    msg["From"] = os.getenv("SMTP_USER") or to
    msg["To"] = to
    msg.set_content(text)
    with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=30) as smtp:
        smtp.starttls()
        if os.getenv("SMTP_USER"):
            smtp.login(os.environ["SMTP_USER"], os.getenv("SMTP_PASSWORD", ""))
        smtp.send_message(msg)


# ---------------------------------------------------------------- main

def main() -> int:
    now = datetime.now(TZ).strftime("%Y-%m-%d %H:%M")
    old = load_json(STATE_JSON, {})
    new = scrape(now)
    first_run = not old
    for url, p in new.items():
        # dátum prvého výskytu; "" = produkt bol v ponuke už pri spustení sledovania
        p["first_seen"] = old[url].get("first_seen", "") if url in old else ("" if first_run else now)
    changes = [] if first_run else diff(old, new)
    save(new, changes, now)

    qty_known = sum(1 for p in new.values() if p["qty"] is not None)
    in_stock = sum(1 for p in new.values() if p["qty"])
    total_pcs = sum(p["qty"] or 0 for p in new.values())
    print(f"{now}: {len(new)} položiek, {in_stock} skladom ({total_pcs} ks spolu), "
          f"počet kusov známy pri {qty_known}, zmien: {len(changes)}")
    for c in changes:
        print(f"  [{c['typ']}] {c['nazov']}: {c['pred']} → {c['po']}")

    if first_run:
        msg = (f"Blockshop monitor beží ✅\nSledujem {len(new)} položiek, "
               f"{in_stock} je skladom ({total_pcs} ks spolu).")
    else:
        msg = format_message(changes)
    if msg:
        send_telegram(msg)
        send_email(msg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
