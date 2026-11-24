#!/usr/bin/env python3
"""
Sledovanie skladových zásob na blockshop.cz.

Každé spustenie:
  1. stiahne všetky produkty zo všetkých kategórií (jedna AJAX požiadavka na kategóriu),
  2. pri produktoch s variantmi otvorí detail a načíta zásoby jednotlivých variantov,
  3. porovná stav s minulým behom (data/stav.json),
  4. každú zmenu zapíše do data/zmeny.csv a aktuálny stav do data/stav.csv,
  5. voliteľne pošle upozornenie na Telegram a/alebo e-mail.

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
from datetime import datetime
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


# ---------------------------------------------------------------- sťahovanie

def new_session() -> requests.Session:
    s = requests.Session()
    s.headers.update(HEADERS)
    # Počty kusov e-shop ukazuje len v rámci relácie (cookie PHPSESSID),
    # preto najprv navštívime úvodnú stránku.
    request(s, "GET", BASE + "/")
    print(f"relácia: {'PHPSESSID' in s.cookies}")
    return s


def discover_categories(s: requests.Session) -> list[tuple[str, str]]:
    """[(id, url kategórie), ...]"""
    try:
        html = request(s, "GET", BASE + "/mapa-webu").text
        found = dict((m.group(2), BASE + m.group(0))
                     for m in re.finditer(r"/category/([a-z0-9-]+)/(\d+)", html))
        if found:
            return sorted(found.items(), key=lambda x: int(x[0]))
    except requests.RequestException:
        pass
    return [(c, f"{BASE}/category/x/{c}") for c in FALLBACK_CATEGORIES]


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


PAGE_SIZE = 48


def fetch_category(s: requests.Session, cat_id: str, cat_url: str) -> list[dict]:
    # Rovnaká požiadavka, akú posiela tlačidlo „Načíst více produktů".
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
            "p_price_currency": "", "order_by": "", "product_count": PAGE_SIZE,
            "page": page, "display_type": "grid", "c": cat_id, "show_more_products_btn": 1,
        }
        r = request(s, "POST", BASE + "/ajax/get_category_products.php", data=data, headers=headers)
        items = parse_category_html(r.text)
        fresh = [p for p in items if p["url"] not in seen]
        for p in fresh:
            seen[p["url"]] = p
        print(f"  kategória {cat_id}, strana {page}: {len(items)} kariet, {len(fresh)} nových")
        if not fresh:
            break
        time.sleep(1)
    return list(seen.values())


def scrape() -> dict[str, dict]:
    s = new_session()
    products: dict[str, dict] = {}
    for cat_id, cat_url in discover_categories(s):
        request(s, "GET", cat_url, headers={"Referer": BASE + "/"})  # ako keby človek otvoril kategóriu
        for p in fetch_category(s, cat_id, cat_url):
            products.setdefault(p["url"], p)
        time.sleep(1)
    print(f"produktov vo výpisoch: {len(products)}")

    result: dict[str, dict] = {}
    for url, p in products.items():
        if p["has_variants"]:
            time.sleep(1)
            try:
                html = request(s, "GET", BASE + url).text
                variants = parse_variants_html(html, p["name"])
            except requests.RequestException as e:
                print(f"! detail {url}: {e}", file=sys.stderr)
                variants = []
            if variants:
                for v in variants:
                    result[v["url"]] = v
                continue
        p.pop("has_variants", None)
        result[url] = p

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

def save(state: dict, changes: list[dict], now: str) -> None:
    DATA.mkdir(exist_ok=True)
    STATE_JSON.write_text(json.dumps(state, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")

    with STATE_CSV.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["nazov", "stav", "ks", "cena_kc", "url", "aktualizovane"])
        for p in sorted(state.values(), key=lambda x: x["name"].lower()):
            w.writerow([p["name"], p["status"], "" if p["qty"] is None else p["qty"],
                        p.get("price") or "", BASE + p["url"], now])

    new_file = not CHANGES_CSV.exists()
    with CHANGES_CSV.open("a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        if new_file:
            w.writerow(["cas", "typ", "nazov", "pred", "po", "url"])
        for c in changes:
            w.writerow([now, c["typ"], c["nazov"], c["pred"], c["po"], c["url"]])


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
    old = json.loads(STATE_JSON.read_text(encoding="utf-8")) if STATE_JSON.exists() else {}
    new = scrape()
    first_run = not old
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
