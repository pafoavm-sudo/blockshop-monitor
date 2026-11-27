# Redizajn prehľadu Blockshop – implementačný plán

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prerobiť prehľad do tmavého fialovo-modrého vzhľadu s bočným menu podľa návrhu používateľa, s obdobím 30 dní, porovnaním s predchádzajúcim obdobím a opraveným „veľkým poklesom“.

**Architecture:** Prehľad je artefakt typu Data (slug `e86d0b01-c9df-40ec-a88d-794ddeebe412`). Stránka = `files/index.html`, `files/style.css`, `files/calcs.js`, `files/draw.js`; farby = dokument `dash/look`. Zdroj pravdy kódu je `dashboard/` v repozitári, do artefaktu sa zapisuje cez `db_write`.

**Tech Stack:** HTML/CSS, JavaScript (d3 v7 a `dash` API typu Data), Node 22 + jsdom 24 na testy.

**Spec:** `docs/superpowers/specs/2026-11-27-dashboard-redesign-design.md`

## Global Constraints
- Bez fotiek produktov, objednávok, importu/exportu, nastavení a avatara.
- Žiadne vymyslené čísla: percento oproti predchádzajúcemu obdobiu len ak prvá kontrola ≤ začiatok predchádzajúceho obdobia; krivka len so skutočnými dňami.
- Obdobia: `dnes`, `7d`, `30d`, `all`; počítané od poslednej kontroly.
- Súbory bez znakov `"` a `\` (zápis do artefaktu ako JSON reťazec); každé volanie `db_write` do 64 KB.
- Farby len cez tokeny (`--color-*`, `dash.colors`) a `dash/look`; žiadne externé fonty ani obrázky.
- Veľký pokles = pokles jednej položky (variantu) o ≥ 5 ks v jednej kontrole.

## Review Focus
- Obdobie bez dát (napr. 30 dní pri 3 dňoch sledovania) → percento sa nezobrazí, nič nespadne.
- Obdobie „Dnes“ tesne po polnoci (žiadna zmena) → nuly a správy „zatiaľ nič“, nie chyby.
- Produkt s 88 variantmi, každý −1 → nie je „veľký pokles“.
- Úzke okno (≈ 400 px) → menu sa zmení na lištu, tabuľky sa posúvajú do strany.
- Prázdne `najpredavanejsie` → rebríček ukáže správu, nie chybu.

---

### Task 1: Výpočty (calcs.js)

**Files:**
- Modify: `dashboard/calcs.js`
- Create: `dashboard/test/calcs.test.mjs` (spúšťa calcs na `data/prehlad.json` s náhradným `dash`/`d3`)

**Interfaces:**
- Produces: `window.bsT.window(ob, suhrn) -> {since, start, last, days, prevSince, prevComplete}`; calc `kpi` riadok navyše `predane_pred`, `trzba_pred`, `zmena_ks_pct`, `zmena_kc_pct` (null, ak `prevComplete` je false); `udalosti[].velky_pokles` a `top[].najvacsi_pokles` počítané z poklesu jednej položky.

- [ ] Step 1: Test `30d` = `all` pri 2,1 dňa dát; `kpi.zmena_ks_pct === null` pre `7d`, `30d`, `all`; pre `dnes` 26. 11. `prevComplete` true, `predane_pred === 25` (kontroly 25. 11. 5:15 a 12:43, teda do 13:19) a `zmena_ks_pct === 124`.
- [ ] Step 2: Test `udalosti` pri `2026-11-25 15:34`: `velky_pokles` neobsahuje MINI LUXURY CAR; pri `2026-11-26 13:19` obsahuje „Viper … −11“.
- [ ] Step 3: Spustiť `node dashboard/test/calcs.test.mjs` → FAIL.
- [ ] Step 4: Implementovať: `30d` okno; `prevSince = start − (last − start)`, `prevComplete = prvá kontrola ≤ prevSince`; pre `dnes` predchádzajúce obdobie = včera do rovnakého času; veľký pokles podľa `z.url`.
- [ ] Step 5: Test → PASS. Commit.

### Task 2: Vzhľad a rozloženie (index.html, style.css, draw.js, dash/look)

**Files:**
- Modify: `dashboard/index.html`, `dashboard/style.css`, `dashboard/draw.js`
- Create: `dashboard/look.json`, `dashboard/test/render.test.mjs` (jsdom)

**Interfaces:**
- Consumes: calcs z Task 1 (`kpi`, `dni`, `top`, `rychlo`, `podkat_trzba`, `pasma`, `udalosti`, `ceny`, `top_dnes`).
- Produces: sekcie s id `prehlad`, `produkty`, `sklad`, `udalosti`, `rebricky`, `kategorie`; menu odkazy `#…` na ne.

- [ ] Step 1: Render test: žiadne výnimky pre všetky 4 obdobia; menu má 6 odkazov na existujúce id; `[data-draw=top] tr` = 10, po kliknutí „Zobraziť všetky“ = min(40, počet); spodná časť udalostí = 3 položky; krivka má `path` s počtom bodov = počet dní; percento skryté, keď `zmena_ks_pct` je null.
- [ ] Step 2: Spustiť → FAIL.
- [ ] Step 3: Implementovať rozloženie podľa specu (bočné menu, prepínač 4 obdobia, hlavný panel so žiarou a percentom, dlaždice s ikonami, karty dní + krivka, top 10 + podkategórie + pásma, spodný rad, plné sekcie). `look.json`: tmavá paleta (pozadie ~#0E1122, panel ~#161A2E, text ~#EEF0FA, akcent fialová ~#7C5CFF) pre light aj dark.
- [ ] Step 4: Test → PASS; kontrola bez `"` a `\` v súboroch. Commit.

### Task 3: Nasadenie do artefaktu

- [ ] Step 1: `db_write`: `dash/look` (set), `files/style.css`, `files/calcs.js` (set); potom `files/draw.js`; nakoniec `files/index.html` (update s ifVersion).
- [ ] Step 2: Overiť `data/users/<id>/check` a `runs` (alebo vykreslenie v Chrome); opraviť chyby.
- [ ] Step 3: Commit a push `dashboard/`.
