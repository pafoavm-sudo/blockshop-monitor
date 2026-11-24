# Blockshop monitor

Sleduje skladové zásoby **všetkých produktov** na [blockshop.cz](https://www.blockshop.cz), vrátane počtu kusov a jednotlivých variantov.

## Ako to funguje

- Pre každú kategóriu (Mould King, Další stavebnice, Hračky, ~306 produktov) stačí **jedna požiadavka**. Ide na rovnaké rozhranie, ktoré e-shop používa pri tlačidle „Načíst více produktů“, a vráti stav aj počet kusov, napr. `Skladem-ihned k odeslání (3 ks)`.
- Produkty s variantmi (napr. Botanical & Floral) skript otvorí zvlášť a uloží každý variant ako samostatnú položku.
- Počty kusov e-shop ukazuje len v rámci relácie. Skript preto najprv otvorí úvodnú stránku a získa cookie `PHPSESSID`. Prihlásenie netreba.
- Hodinový beh trvá asi minútu. Raz denne beh navyše prejde všetky podkategórie a stránky kategórií (zoznam najpredávanejších, poradie novosti). Parametre z detailov produktov sa dopĺňajú postupne, 60 za beh.

## Výstupy (priečinok `data/`)

| súbor | obsah |
|---|---|
| `stav.csv` | aktuálny stav všetkých položiek: názov, stav, ks, cena, hodnota, kategória, podkategórie, odkaz. Otvoríš ho v Exceli. |
| `zmeny.csv` | história všetkých zmien: čas, typ, názov, pred → po |
| `suhrn.csv` | jeden riadok za každý beh: počet položiek, skladom, vypredané, kusov spolu, hodnota zásob |
| `prehlad.json` | podklad pre prehľad (dashboard): produkty, zmeny za posledných 60 dní, súhrn |
| `najpredavanejsie.csv` | raz denne: 5 „nejprodávanějších“ produktov, ktoré e-shop ukazuje v každej kategórii |
| `detaily.json` | parametre z detailu produktu (číslo setu, počet dielov, vek, výrobca, cena bez DPH…), obnova po 14 dňoch |
| `kategorie.json` | raz denne: kategórie, zaradenie produktov do podkategórií, poradie od najnovšieho |
| `stav.json` | interný stav na porovnanie s ďalším behom |

Typy zmien: `znova_skladom`, `vypredane`, `pocet_ks`, `cena`, `novy`, `zmizol`, `stav`.
Z poklesov v `pocet_ks` sa dá odhadnúť, koľko kusov sa predalo.

## Spustenie na GitHube (zadarmo, beží samo každú hodinu)

1. Na GitHube si vytvor nový repozitár (môže byť súkromný) a nahraj doň všetky súbory z tohto priečinka. Priečinok `.github` musí ostať zachovaný.
2. Ak chceš upozornenia, nastav ich v **Settings → Secrets and variables → Actions → New repository secret** (pozri nižšie).
3. Prvý beh spustíš ručne: **Actions → Blockshop monitor → Run workflow**. Ďalej to už beží každú hodinu samo.

Prvý beh si len uloží východiskový stav. Na Telegram pošle správu „monitor beží“ s počtom sledovaných položiek. Od druhého behu hlási zmeny.

### Upozornenia na Telegram (odporúčané)

1. V Telegrame napíš [@BotFather](https://t.me/BotFather) → `/newbot`. Dostaneš **token**, ten ulož ako secret `TELEGRAM_TOKEN`.
2. Napíš svojmu novému botovi ľubovoľnú správu. Potom otvor `https://api.telegram.org/bot<TOKEN>/getUpdates` a nájdi `"chat":{"id": ...}`. Toto číslo ulož ako secret `TELEGRAM_CHAT_ID`.

### Upozornenia e-mailom (voliteľné)

Secrets `SMTP_HOST`, `SMTP_PORT` (zvyčajne 587), `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_TO`.
Pri Gmaile: `smtp.gmail.com`, ako heslo použi [heslo aplikácie](https://myaccount.google.com/apppasswords).

### Čo sa hlási

Predvolene sa hlási: znova skladom, vypredané, nový produkt, zmiznutý produkt a zmena ceny.
Ak chceš správu aj pri každej zmene počtu kusov, napr. 7 → 6, pridaj v **Variables** premennú `NOTIFY_QTY_CHANGES` s hodnotou `1`.
Do `zmeny.csv` sa zapisujú všetky zmeny vždy, aj bez tohto nastavenia.

Interval zmeníš v `.github/workflows/monitor.yml`, riadok `cron`. Napríklad `*/30 * * * *` znamená každých 30 minút.

## Spustenie na vlastnom počítači

```bash
pip install -r requirements.txt
python monitor.py
```

Pravidelné spúšťanie nastavíš cez cron (Linux/Mac) alebo Plánovač úloh (Windows). Upozornenia nastavíš rovnakými premennými prostredia ako vyššie.

## Keď niečo prestane fungovať

Ak e-shop zmení web a skript nenájde počty kusov alebo načíta podozrivo málo produktov, beh skončí chybou a stav **neprepíše**. GitHub ti o zlyhanom behu pošle e-mail.
