# Redizajn prehľadu Blockshop (2026-11-27)

## Zámer
Prehľad „Blockshop: čo sa predáva“ má pôsobiť ako hotový produkt, nie ako vygenerovaný dashboard. Vzorom je návrh používateľa (tmavý fialovo-modrý vzhľad s bočným menu). Účel ostáva: prieskum, čo a ako sa na blockshop.cz predáva, pre plánovanie vlastného e-shopu.

## Ciele
- Vzhľad podľa návrhu: tmavomodrá plocha, tmavšie panely, fialový akcent, žiara v hlavnom paneli, ikony, výrazné farebné štítky.
- Bočné menu so skokmi na časti stránky: Prehľad, Produkty, Sklad, Zmeny a udalosti, Rebríčky, Kategórie; dole čas poslednej kontroly. Na mobile lišta hore.
- Prepínač obdobia Dnes / 7 dní / 30 dní / Od začiatku.
- Rozloženie: hlavný panel + 4 dlaždice; karty dní + krivka predaja; top 10 + podkategórie + cenové pásma; spodný rad (súhrn, posledné 3 udalosti, top 3 rebríčka); pod tým plné sekcie (Predáva sa rýchlo, Zmeny a udalosti + zmeny cien, Rebríčky, Kategórie, Produkty/katalóg).
- Oprava: „veľký pokles naraz“ len pre jednu položku, nie súčet variantov.

## Non-goals
- Fotky produktov, objednávky, import/export, nastavenia, avatar.
- Zmena monitora alebo rannej naplánovanej úlohy.

## Anti-goals
- Vymyslené čísla: percento oproti predchádzajúcemu obdobiu len pri úplných dátach za porovnávané obdobie; krivka len so skutočnými dňami.

## Obmedzenia
- Artefakt typu Data: stránka v `files/*`, dáta z jedného súboru `prehlad.json` (4 datasety), farby cez `dash/look` + tokeny, žiadne externé fonty ani obrázky.
- Zápis cez db_write do 64 KB na volanie.

## Prístupy
1. **Prerobiť súčasný Data prehľad (zvolené)** – ostáva ranná obnova, Sources a overiteľnosť čísel.
2. Samostatná ručne písaná stránka – stratila by automatickú obnovu dát.
3. Maketa na plátne Design – statická, nie živé dáta.

## Rozhodnutia ponechané na implementáciu
- Presné farby a rozmery, ikonky (vlastné SVG), správanie „Zobraziť všetky“.
