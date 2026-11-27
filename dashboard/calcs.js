// ---------- načítanie podkladu (prehlad.json)
dash.loader('produkty', {
  description: 'Vyberie zoznam položiek (produkty a varianty) z prehlad.json.',
  fn: ({answer}) => ({
    columns: ['nazov', 'stav', 'ks', 'cena_kc', 'hodnota_kc', 'kategoria', 'podkategorie', 'cislo_setu', 'vyrobca', 'pocet_dielov', 'vek', 'rc', 'cena_bez_dph', 'povodna_cena', 'bezna_cena', 'poradie_novosti', 'prvy_vyskyt', 'variant', 'url', 'produkt_url', 'aktualizovane'],
    rows: answer.produkty,
  }),
});
dash.loader('zmeny', {
  description: 'Vyberie zmeny za posledných 60 dní z prehlad.json.',
  fn: ({answer}) => ({columns: ['cas', 'typ', 'nazov', 'pred', 'po', 'pred_ks', 'po_ks', 'pred_cena', 'po_cena', 'url'], rows: answer.zmeny}),
});
dash.loader('suhrn', {
  description: 'Vyberie súhrn z každej kontroly z prehlad.json.',
  fn: ({answer}) => ({columns: ['cas', 'poloziek', 'skladom', 'vypredane', 'ks_spolu', 'hodnota_kc'], rows: answer.suhrn}),
});
dash.loader('najpredavanejsie', {
  description: 'Vyberie denné zoznamy najpredávanejších z prehlad.json.',
  fn: ({answer}) => ({columns: ['datum', 'kategoria', 'poradie', 'nazov', 'url'], rows: answer.najpredavanejsie || []}),
});

// ---------- spoločné pomôcky (obdobie a čas)
window.bsT = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const parse = (s) => {
    const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})(?: ([0-9]{2}):([0-9]{2}))?/.exec(s || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
  };
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // Okno obdobia, počítané od poslednej kontroly (nie od teraz), aby staré dáta neukazovali nulu.
  // Predchádzajúce obdobie má rovnakú dĺžku (pri Dnes: včera do rovnakého času) a je úplné,
  // len ak sledovanie začalo najneskôr na jeho začiatku.
  const window_ = (ob, suhrn) => {
    const casy = suhrn.map((r) => r.cas).filter(Boolean).sort();
    const last = casy[casy.length - 1] || '';
    const first = casy[0] || '';
    const lastD = parse(last);
    let since = '', prevStart = '', prevEnd = '';
    if (lastD && ob === 'dnes') {
      const d = new Date(lastD); d.setHours(0, 0, 0, 0); since = fmt(d);
      prevStart = fmt(new Date(d.getTime() - 864e5)); prevEnd = fmt(new Date(lastD.getTime() - 864e5));
    }
    const back = {'7d': 7, '30d': 30}[ob];
    if (lastD && back) {
      since = fmt(new Date(lastD.getTime() - back * 864e5));
      prevStart = fmt(new Date(lastD.getTime() - 2 * back * 864e5)); prevEnd = since;
    }
    const start = since && since > first ? since : first;
    const days = lastD && parse(start) ? Math.max((lastD - parse(start)) / 864e5, 1 / 24) : 1;
    const prevComplete = Boolean(prevStart && first && first <= prevStart);
    return {since, start, last, days, prevStart, prevEnd, prevComplete};
  };
  return {pad, parse, fmt, window: window_};
})();
window.bsBase = (nazov) => String(nazov || '').split(' – ')[0]
  .replace(/ ?Mould King®?/g, '').replace(/ [|] /g, ' ')
  .replace(/ ?- ?(Models|Creative [Ii]dea|Military|MKing ?Engine.*|Mini World|World Railway|Technika|Architecture|Příslušenství|Merry Christmas|Flower World|Spongebob.*)( .*)?$/, '').trim();
window.bsQty = (z) => z.pred_ks != null && z.po_ks != null;

// ---------- výpočty
dash.calc('kpi', {
  title: 'Hlavné čísla',
  description: 'Predané kusy, tržba (pokles × aktuálna cena) a naskladnenie vo zvolenom období a zmena oproti rovnako dlhému predchádzajúcemu obdobiu (len ak je úplné); skladom, kusy a hodnota zásob z poslednej kontroly.',
  inputs: ['produkty', 'zmeny', 'suhrn'],
  fn: (produkty, zmeny, suhrn) => {
    const ob = dash.params().obdobie || 'all';
    const w = window.bsT.window(ob, suhrn);
    const cena = new Map(produkty.map((p) => [p.url, p.cena_kc || 0]));
    const zz = zmeny.filter((z) => z.cas >= w.since && window.bsQty(z));
    const pred = zz.filter((z) => z.po_ks < z.pred_ks);
    const predane = d3.sum(pred, (z) => z.pred_ks - z.po_ks);
    const trzba = d3.sum(pred, (z) => (z.pred_ks - z.po_ks) * (cena.get(z.url) || 0));
    const inStock = (p) => (p.ks != null ? p.ks > 0 : /^sklad/i.test(p.stav || ''));
    const prev = w.prevComplete ? zmeny.filter((z) => z.cas >= w.prevStart && z.cas < w.prevEnd && window.bsQty(z) && z.po_ks < z.pred_ks) : [];
    const predPred = d3.sum(prev, (z) => z.pred_ks - z.po_ks);
    const trzbaPred = d3.sum(prev, (z) => (z.pred_ks - z.po_ks) * (cena.get(z.url) || 0));
    const pct = (a, b) => (w.prevComplete && b > 0 ? Math.round(((a - b) / b) * 100) : null);
    return [{
      obdobie: ob, od: w.start, do: w.last, dni: Math.round(w.days * 10) / 10,
      predane_ks: predane, trzba_kc: Math.round(trzba),
      za_den_ks: Math.round(w.days >= 1 ? predane / w.days : predane), za_den_kc: Math.round(w.days >= 1 ? trzba / w.days : trzba),
      naskladnene_ks: d3.sum(zz.filter((z) => z.po_ks > z.pred_ks), (z) => z.po_ks - z.pred_ks),
      poloziek: produkty.length, skladom: produkty.filter(inStock).length,
      vypredane: produkty.filter((p) => p.ks === 0).length,
      ks_spolu: d3.sum(produkty, (p) => p.ks || 0), hodnota_kc: d3.sum(produkty, (p) => p.hodnota_kc || 0),
      dochadza: produkty.filter((p) => p.ks >= 1 && p.ks <= 3).length,
      predane_pred: w.prevComplete ? predPred : null, trzba_pred: w.prevComplete ? Math.round(trzbaPred) : null,
      zmena_ks_pct: pct(predane, predPred), zmena_kc_pct: pct(trzba, trzbaPred),
      aktualizovane: w.last,
    }];
  },
});

dash.calc('dni', {
  title: 'Predaj po dňoch',
  description: 'Za každý deň vo zvolenom období: predané kusy, tržba, vypredané a naskladnené položky a čas prvej a poslednej kontroly.',
  inputs: ['zmeny', 'produkty', 'suhrn'],
  fn: (zmeny, produkty, suhrn) => {
    const ob = dash.params().obdobie || 'all';
    const w = window.bsT.window(ob, suhrn);
    const cena = new Map(produkty.map((p) => [p.url, p.cena_kc || 0]));
    const m = new Map();
    const day = (d) => m.get(d) || m.set(d, {datum: d, predane_ks: 0, trzba_kc: 0, vypredane: 0, naskladnene_ks: 0, naskladnene_pol: 0, prva: '', posledna: ''}).get(d);
    for (const r of suhrn) {
      if (!r.cas || r.cas < w.since) continue;
      const x = day(r.cas.slice(0, 10)); const t = r.cas.slice(11);
      if (!x.prva || t < x.prva) x.prva = t;
      if (t > x.posledna) x.posledna = t;
    }
    for (const z of zmeny) {
      if (z.cas < w.since) continue;
      const x = day(z.cas.slice(0, 10));
      if (z.typ === 'vypredane') x.vypredane += 1;
      if (!window.bsQty(z)) continue;
      if (z.po_ks < z.pred_ks) { x.predane_ks += z.pred_ks - z.po_ks; x.trzba_kc += (z.pred_ks - z.po_ks) * (cena.get(z.url) || 0); }
      if (z.po_ks > z.pred_ks) { x.naskladnene_ks += z.po_ks - z.pred_ks; x.naskladnene_pol += 1; }
    }
    return [...m.values()].map((x) => ({...x, trzba_kc: Math.round(x.trzba_kc)})).sort((a, b) => (a.datum < b.datum ? 1 : -1));
  },
});

dash.calc('top', {
  title: 'Najpredávanejšie produkty',
  description: 'Predané kusy a tržba za produkt (varianty spolu) vo zvolenom období; tempo = predané ÷ dni obdobia (aspoň 1 deň); vydrží = zásoba ÷ tempo.',
  inputs: ['zmeny', 'produkty', 'suhrn'],
  fn: (zmeny, produkty, suhrn) => {
    const ob = dash.params().obdobie || 'all';
    const w = window.bsT.window(ob, suhrn);
    const byUrl = new Map(produkty.map((p) => [p.url, p]));
    const groups = new Map();
    const group = (key, p, nazov) => {
      if (!groups.has(key)) groups.set(key, {produkt_url: key, nazov: window.bsBase(nazov), varianty: 0, podkategorie: (p && p.podkategorie) || '', cislo_setu: (p && p.cislo_setu) || '', cena_od: null, cena_do: null, ks_teraz: 0, ks_znamy: true, predane_ks: 0, trzba_kc: 0, najvacsi_pokles: 0});
      return groups.get(key);
    };
    for (const p of produkty) {
      const g = group(p.produkt_url || p.url, p, p.nazov);
      g.varianty += 1;
      if (p.ks == null) g.ks_znamy = false;
      g.ks_teraz += p.ks || 0;
      if (p.cena_kc != null) { g.cena_od = g.cena_od == null ? p.cena_kc : Math.min(g.cena_od, p.cena_kc); g.cena_do = g.cena_do == null ? p.cena_kc : Math.max(g.cena_do, p.cena_kc); }
    }
    for (const z of zmeny) {
      if (z.cas < w.since || !window.bsQty(z) || z.po_ks >= z.pred_ks) continue;
      const p = byUrl.get(z.url);
      const g = group(p ? p.produkt_url || p.url : z.url, p, z.nazov);
      const d = z.pred_ks - z.po_ks;
      g.predane_ks += d; g.trzba_kc += d * ((p && p.cena_kc) || 0); g.najvacsi_pokles = Math.max(g.najvacsi_pokles, d);
    }
    return [...groups.values()].filter((g) => g.predane_ks > 0).map((g) => {
      const tempo = g.predane_ks / Math.max(w.days, 1);
      return {
        produkt_url: g.produkt_url, nazov: g.nazov, varianty: g.varianty, podkategorie: g.podkategorie, cislo_setu: g.cislo_setu,
        cena_od: g.cena_od, cena_do: g.cena_do, predane_ks: g.predane_ks, trzba_kc: Math.round(g.trzba_kc),
        ks_teraz: g.ks_znamy ? g.ks_teraz : null, tempo_den: Math.round(tempo * 10) / 10,
        vydrzi_dni: g.ks_znamy ? Math.round(g.ks_teraz / tempo) : null, najvacsi_pokles: g.najvacsi_pokles,
      };
    }).sort((a, b) => b.predane_ks - a.predane_ks || b.trzba_kc - a.trzba_kc);
  },
});

dash.calc('rychlo', {
  title: 'Predáva sa rýchlo, zásoba dochádza',
  description: 'Produkty s aspoň 2 predanými kusmi v období, ktorých zásoba vydrží najviac 14 dní, zoradené podľa tempa predaja.',
  inputs: ['top'],
  fn: (top) => top.filter((r) => r.predane_ks >= 2 && r.vydrzi_dni != null && r.vydrzi_dni <= 14)
    .sort((a, b) => b.tempo_den - a.tempo_den || a.vydrzi_dni - b.vydrzi_dni).slice(0, 12),
});

dash.calc('podkat_trzba', {
  title: 'Tržba podľa podkategórie',
  description: 'Tržba a predané kusy za každú podkategóriu e-shopu vo zvolenom období (produkt môže byť vo viacerých).',
  inputs: ['top'],
  fn: (top) => {
    const m = new Map();
    for (const r of top) {
      const cats = (r.podkategorie || '').split(' | ').filter(Boolean);
      for (const c of cats.length ? cats : ['Bez podkategórie']) {
        const x = m.get(c) || {podkategoria: c, trzba_kc: 0, predane_ks: 0};
        x.trzba_kc += r.trzba_kc; x.predane_ks += r.predane_ks; m.set(c, x);
      }
    }
    return [...m.values()].sort((a, b) => b.trzba_kc - a.trzba_kc);
  },
});

dash.calc('pasma', {
  title: 'Predaj podľa ceny',
  description: 'Podiel cenového pásma na predaných kusoch v období a na počte produktov v ponuke (varianty ako jeden produkt, podľa najnižšej ceny).',
  inputs: ['top', 'produkty'],
  fn: (top, produkty) => {
    const bands = [[0, 500, 'do 500 Kč'], [500, 1000, '500–1 000'], [1000, 2000, '1 000–2 000'], [2000, 4000, '2 000–4 000'], [4000, 1e9, 'nad 4 000']];
    const minCena = new Map();
    for (const p of produkty) {
      const k = p.produkt_url || p.url;
      if (p.cena_kc != null) minCena.set(k, Math.min(minCena.has(k) ? minCena.get(k) : 1e9, p.cena_kc));
    }
    const sold = d3.sum(top, (r) => r.predane_ks) || 1;
    const offer = minCena.size || 1;
    return bands.map(([lo, hi, pasmo]) => {
      const s = d3.sum(top.filter((r) => r.cena_od != null && r.cena_od >= lo && r.cena_od < hi), (r) => r.predane_ks);
      const o = [...minCena.values()].filter((c) => c >= lo && c < hi).length;
      return {pasmo, predane_ks: s, podiel_predaj: Math.round((s / sold) * 100), ponuka: o, podiel_ponuka: Math.round((o / offer) * 100)};
    });
  },
});

dash.calc('udalosti', {
  title: 'Kontroly a udalosti',
  description: 'Každá kontrola so zmenami vo zvolenom období: predané kusy, tržba, vypredané, naskladnené, nové a zmiznuté produkty, zmeny cien a poklesy jednej položky o 5 a viac kusov.',
  inputs: ['zmeny', 'produkty', 'suhrn'],
  fn: (zmeny, produkty, suhrn) => {
    const ob = dash.params().obdobie || 'all';
    const w = window.bsT.window(ob, suhrn);
    const byUrl = new Map(produkty.map((p) => [p.url, p]));
    const m = new Map();
    for (const z of zmeny) {
      if (z.cas < w.since) continue;
      if (!m.has(z.cas)) m.set(z.cas, {cas: z.cas, predane_ks: 0, trzba_kc: 0, naskladnene_ks: 0, ceny: 0, zdrazene: 0, _sold: new Map(), _out: new Map(), _in: new Set(), _new: [], _gone: [], _big: []});
      const e = m.get(z.cas);
      const p = byUrl.get(z.url);
      const key = p ? p.produkt_url || p.url : z.url;
      const name = window.bsBase(z.nazov);
      if (z.typ === 'cena') { e.ceny += 1; if (z.po_cena > z.pred_cena) e.zdrazene += 1; continue; }
      if (z.typ === 'novy') { e._new.push(name); continue; }
      if (z.typ === 'zmizol') { e._gone.push(name); continue; }
      if (z.typ === 'vypredane') e._out.set(key, {name, n: (e._out.get(key) || {n: 0}).n + 1});
      if (!window.bsQty(z)) continue;
      if (z.po_ks < z.pred_ks) {
        const d = z.pred_ks - z.po_ks;
        e.predane_ks += d; e.trzba_kc += d * ((p && p.cena_kc) || 0);
        const s = e._sold.get(key) || {name, n: 0}; s.n += d; e._sold.set(key, s);
        if (d >= 5) e._big.push(`${name} −${d}`);
      }
      if (z.po_ks > z.pred_ks) { e.naskladnene_ks += z.po_ks - z.pred_ks; e._in.add(key); }
    }
    return [...m.values()].map((e) => ({
      cas: e.cas, predane_ks: e.predane_ks, trzba_kc: Math.round(e.trzba_kc), naskladnene_ks: e.naskladnene_ks,
      naskladnene_pol: e._in.size, ceny: e.ceny, zdrazene: e.zdrazene,
      najviac: [...e._sold.values()].sort((a, b) => b.n - a.n).slice(0, 5).map((s) => `${s.name} −${s.n}`),
      vypredane: [...e._out.values()].map((o) => (o.n > 1 ? `${o.name} (${o.n} varianty)` : o.name)),
      velky_pokles: e._big,
      nove: e._new, zmizle: e._gone,
    })).sort((a, b) => (a.cas < b.cas ? 1 : -1)).slice(0, 60);
  },
});

dash.calc('ceny', {
  title: 'Zmeny cien',
  description: 'Zmeny ceny vo zvolenom období, varianty s rovnakou zmenou spolu; percento = (nová − pôvodná) ÷ pôvodná.',
  inputs: ['zmeny', 'produkty', 'suhrn'],
  fn: (zmeny, produkty, suhrn) => {
    const ob = dash.params().obdobie || 'all';
    const w = window.bsT.window(ob, suhrn);
    const byUrl = new Map(produkty.map((p) => [p.url, p]));
    const m = new Map();
    for (const z of zmeny) {
      if (z.typ !== 'cena' || z.cas < w.since || z.pred_cena == null || z.po_cena == null) continue;
      const p = byUrl.get(z.url);
      const prod = p ? p.produkt_url || p.url : z.url;
      const key = [z.cas, prod, z.pred_cena, z.po_cena].join('|');
      const x = m.get(key) || {kluc: key, cas: z.cas, produkt_url: prod, nazov: window.bsBase(z.nazov), pred: z.pred_cena, po: z.po_cena, zmena_pct: Math.round(((z.po_cena - z.pred_cena) / z.pred_cena) * 1000) / 10, variantov: 0};
      x.variantov += 1; m.set(key, x);
    }
    return [...m.values()].sort((a, b) => (a.cas < b.cas ? 1 : a.cas > b.cas ? -1 : Math.abs(b.zmena_pct) - Math.abs(a.zmena_pct)));
  },
});

dash.calc('top_dnes', {
  title: 'Rebríček e-shopu dnes',
  description: 'Posledný denný zoznam najpredávanejších z každej kategórie a posun oproti predchádzajúcemu dňu.',
  inputs: ['najpredavanejsie', 'produkty'],
  fn: (najpredavanejsie, produkty) => {
    const dni = [...new Set(najpredavanejsie.map((r) => r.datum))].sort();
    const dnes = dni[dni.length - 1];
    const vcera = dni[dni.length - 2];
    const pred = new Map(najpredavanejsie.filter((r) => r.datum === vcera).map((r) => [r.kategoria + '|' + r.url, r.poradie]));
    const velkost = new Map();
    for (const p of produkty) for (const c of (p.podkategorie || '').split(' | ').filter(Boolean)) velkost.set(c, (velkost.get(c) || 0) + 1);
    return najpredavanejsie.filter((r) => r.datum === dnes).map((r) => ({
      datum: r.datum, kategoria: r.kategoria, poradie: r.poradie, nazov: r.nazov, url: r.url,
      vcera: vcera ? (pred.get(r.kategoria + '|' + r.url) ?? 0) : null,
      velkost: velkost.get(r.kategoria) || 9999,
    }));
  },
});
