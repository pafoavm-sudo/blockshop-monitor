// ---------- formáty a pomôcky
window.bsF = (() => {
  const nb = String.fromCharCode(160);
  const loc = d3.formatLocale({decimal: ',', thousands: nb, grouping: [3], currency: ['', nb + 'Kč']});
  const num = loc.format(',d');
  const T = window.bsT;
  const wd = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
  return {
    nb,
    num: (v) => (v == null || isNaN(v) ? '—' : num(Math.round(v))),
    kc: (v) => (v == null || isNaN(v) ? '—' : num(Math.round(v)) + nb + 'Kč'),
    pct: (v) => (v == null || isNaN(v) ? '—' : loc.format(',.1f')(v) + nb + '%'),
    delta: (v) => (v == null ? '' : (v > 0 ? '↑ +' : v < 0 ? '↓ ' : '') + num(v) + nb + '%'),
    dt: (s) => { const d = T.parse(s); return d ? `${d.getDate()}. ${d.getMonth() + 1}. o ${d.getHours()}:${T.pad(d.getMinutes())}` : '—'; },
    dtShort: (s) => { const d = T.parse(s); return d ? `${d.getDate()}. ${d.getMonth() + 1}. ${d.getHours()}:${T.pad(d.getMinutes())}` : '—'; },
    day: (s) => { const d = T.parse(s); return d ? `${d.getDate()}. ${d.getMonth() + 1}.` : '—'; },
    weekday: (s) => { const d = T.parse(s); return d ? wd[d.getDay()] : ''; },
    days: (n) => (n === 1 ? '1 deň' : n >= 2 && n <= 4 ? `${n} dni` : `${num(n)} dní`),
    pcs: (n) => `${num(n)} ks`,
    safe: (u) => (typeof u === 'string' && (u.startsWith('https://') || u.startsWith('http://')) ? u : null),
  };
})();
window.bsEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
window.bsLink = (name, url, cls) => {
  const u = window.bsF.safe(url);
  if (!u) return window.bsEl('span', cls, name);
  const a = window.bsEl('a', cls, name); a.href = u; a.target = '_blank'; a.rel = 'noopener'; return a;
};
window.bsState = (el, s, label) => {
  // true, ak sú dáta pripravené; inak vykreslí stav načítania alebo chyby
  if (s.status === 'ok' && s.data) return true;
  el.replaceChildren();
  if (s.status === 'error') el.append(window.bsEl('div', 'bs-msg', `${label} sa nepodarilo načítať.`));
  else el.textContent = '—';
  return false;
};
window.bsIcon = (paths) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'bs-ic'); svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
};
window.bsKpi = () => { const k = dash.data('kpi'); return k.status === 'ok' && k.data && k.data[0] ? k.data[0] : null; };

for (const el of document.querySelectorAll('.bs')) el.style.setProperty('--bs-accent', dash.colors[0]);

// ---------- prepínač obdobia, percentá a menu
(() => {
  const sync = () => {
    const ob = dash.params().obdobie || 'all';
    for (const b of document.querySelectorAll('[data-obdobie]')) {
      const on = b.getAttribute('data-obdobie') === ob;
      b.classList.toggle('bs-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // percentá sa ukážu len pri úplnom predchádzajúcom období
    const k = window.bsKpi();
    const show = (sel, v) => { for (const el of document.querySelectorAll(sel)) { el.hidden = v == null; el.classList.toggle('bs-up', v != null && v >= 0); el.classList.toggle('bs-down', v != null && v < 0); } };
    show('[data-draw=h_zmena]', k ? k.zmena_ks_pct : null);
    show('[data-draw=sum_ks_d]', k ? k.zmena_ks_pct : null);
    show('[data-draw=sum_kc_d]', k ? k.zmena_kc_pct : null);
  };
  for (const b of document.querySelectorAll('[data-obdobie]')) {
    b.addEventListener('click', () => { dash.setParams({obdobie: b.getAttribute('data-obdobie')}); sync(); });
  }
  dash.onData(sync);

  const links = [...document.querySelectorAll('.bs-nav a')];
  const mark = (id) => { for (const a of links) a.classList.toggle('bs-cur', a.getAttribute('href') === '#' + id); };
  for (const a of links) a.addEventListener('click', () => mark(a.getAttribute('href').slice(1)));
  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) mark(e.target.id);
    }, {root: document, rootMargin: '-35% 0px -60% 0px'});
    for (const a of links) { const t = document.getElementById(a.getAttribute('href').slice(1)); if (t) io.observe(t); }
  }
})();

// ---------- čísla
(() => {
  const F = window.bsF;
  const label = (k) => (k.obdobie === 'dnes' ? `dnes, ${F.day(k.do)}` : k.obdobie === '7d' ? 'za posledných 7 dní' : k.obdobie === '30d' ? 'za posledných 30 dní' : `od ${F.day(k.od)} (${String(k.dni).replace('.', ',')} dňa)`);
  const one = (name, fn) => dash.draw(name, (el) => {
    const k = window.bsKpi();
    el.classList.toggle('dash-skeleton', dash.data('kpi').status === 'loading');
    el.textContent = k ? fn(k) : '—';
  });
  one('nav_cas', (k) => F.dtShort(k.aktualizovane));
  one('t_cas', (k) => F.dt(k.aktualizovane));
  one('h_obdobie', label);
  one('h_ks', (k) => F.num(k.predane_ks));
  one('h_zmena', (k) => F.delta(k.zmena_ks_pct));
  one('h_kc', (k) => F.kc(k.trzba_kc));
  one('h_den_ks', (k) => F.num(k.za_den_ks));
  one('h_den_kc', (k) => F.kc(k.za_den_kc));
  one('s_skladom', (k) => F.num(k.skladom));
  one('s_poloziek', (k) => F.num(k.poloziek));
  one('s_ks', (k) => F.num(k.ks_spolu));
  one('s_dochadza', (k) => F.num(k.dochadza));
  one('s_nask', (k) => (k.naskladnene_ks ? '+' + F.num(k.naskladnene_ks) : '0'));
  one('sum_ks', (k) => F.pcs(k.predane_ks));
  one('sum_ks_d', (k) => F.delta(k.zmena_ks_pct));
  one('sum_kc', (k) => F.kc(k.trzba_kc));
  one('sum_kc_d', (k) => F.delta(k.zmena_kc_pct));
  one('sum_den', (k) => F.pcs(k.za_den_ks));
  one('sum_den_kc', (k) => F.kc(k.za_den_kc));
})();

// ---------- stĺpce dní v hlavnom paneli
dash.draw('daybars', (el) => {
  const F = window.bsF;
  const s = dash.data('dni');
  if (!window.bsState(el, s, 'Predaj po dňoch')) return;
  el.replaceChildren();
  const rows = s.data.slice(0, 7).reverse();
  if (!rows.length) return;
  const W = Math.max(180, el.clientWidth), H = 140, top = 20, bottom = 22, gap = 12;
  const bw = Math.min(44, (W - (rows.length - 1) * gap) / rows.length);
  const max = d3.max(rows, (r) => r.predane_ks) || 1;
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Predané kusy po dňoch: ' + rows.map((r) => `${F.day(r.datum)} ${r.predane_ks} ks`).join(', '));
  const grad = svg.append('defs').append('linearGradient').attr('id', 'bs-bar-g').attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  grad.append('stop').attr('offset', '0%').style('stop-color', 'color-mix(in srgb, var(--bs-accent) 70%, white)');
  grad.append('stop').attr('offset', '100%').style('stop-color', 'var(--bs-accent)');
  const x0 = W - rows.length * bw - (rows.length - 1) * gap;
  const g = svg.selectAll('g').data(rows).join('g').attr('transform', (d, i) => `translate(${x0 + i * (bw + gap)},0)`);
  const h = (d) => Math.max(4, ((H - top - bottom) * d.predane_ks) / max);
  g.append('rect').attr('y', (d) => H - bottom - h(d)).attr('width', bw).attr('height', h).attr('rx', 7)
    .style('fill', (d, i) => (i === rows.length - 1 ? 'url(#bs-bar-g)' : 'color-mix(in srgb, var(--bs-accent) 45%, var(--color-panel))'));
  g.append('text').attr('x', bw / 2).attr('y', (d) => H - bottom - h(d) - 6).attr('text-anchor', 'middle').style('font-weight', '800').style('font-size', '14px').text((d) => d.predane_ks);
  g.append('text').attr('class', 'bs-dl').attr('x', bw / 2).attr('y', H - 4).attr('text-anchor', 'middle').text((d) => F.day(d.datum));
});

// ---------- karty dní
dash.draw('days', (el) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('dni');
  if (!window.bsState(el, s, 'Predaj po dňoch')) return;
  el.replaceChildren();
  if (!s.data.length) { el.append(E('div', 'bs-msg', 'V tomto období ešte neprebehla žiadna kontrola.')); return; }
  const k = window.bsKpi();
  const lastDay = k ? String(k.do).slice(0, 10) : '';
  const firstDay = s.data[s.data.length - 1].datum;
  for (const d of s.data.slice(0, 3)) {
    const c = E('div', 'bs-day' + (d.datum === lastDay ? ' bs-today' : ''));
    c.dataset.source = 'dni'; c.dataset.where = 'datum=' + d.datum; c.dataset.field = 'predane_ks';
    const h = E('div', 'bs-day-h');
    const t = E('b'); t.append(window.bsIcon(['M4 6h16v14H4z', 'M4 10h16M8 3v4M16 3v4']), document.createTextNode((d.datum === lastDay ? 'dnes, ' : F.weekday(d.datum) + ' ') + F.day(d.datum)));
    h.append(t, E('span', 'bs-note', d.datum === lastDay ? `do ${d.posledna}` : d.datum === firstDay && d.prva > '06:00' ? `od ${d.prva}` : ''));
    c.append(h);
    const n = E('div', 'bs-day-n', F.num(d.predane_ks)); n.append(E('span', null, 'ks')); c.append(n);
    c.append(E('div', 'bs-day-kc', '≈ ' + F.kc(d.trzba_kc)));
    const chips = E('div', 'bs-chips');
    if (d.vypredane) chips.append(E('span', 'bs-chip bs-bad', d.vypredane === 1 ? '1 vypredaná' : `${d.vypredane} vypredaných`));
    if (d.naskladnene_ks) chips.append(E('span', 'bs-chip bs-ok', `+${F.num(d.naskladnene_ks)} ks naskladnených`));
    if (!d.vypredane && !d.naskladnene_ks) chips.append(E('span', 'bs-chip bs-mute', 'bez vypredania'));
    c.append(chips);
    el.append(c);
  }
});

// ---------- krivka predaja po dňoch
dash.draw('krivka', (el) => {
  const F = window.bsF;
  const s = dash.data('dni');
  if (!window.bsState(el, s, 'Predaj po dňoch')) return;
  el.replaceChildren();
  const rows = s.data.slice().reverse().map((r) => ({...r, t: window.bsT.parse(r.datum)}));
  if (!rows.length) { el.append(window.bsEl('div', 'bs-msg', 'V tomto období ešte neprebehla žiadna kontrola.')); return; }
  const W = Math.max(260, el.clientWidth), H = 200, m = {t: 14, r: 14, b: 24, l: 34};
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Predané kusy po dňoch: ' + rows.map((r) => `${F.day(r.datum)} ${r.predane_ks} ks`).join(', '));
  const x = rows.length > 1 ? d3.scalePoint().domain(rows.map((r) => r.datum)).range([m.l + 8, W - m.r - 8]) : () => (m.l + W - m.r) / 2;
  const y = d3.scaleLinear().domain([0, (d3.max(rows, (r) => r.predane_ks) || 1) * 1.15]).nice().range([H - m.b, m.t]);
  svg.append('g').attr('class', 'bs-grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat(F.num)).call((g) => g.selectAll('text').attr('x', -8));
  svg.append('g').attr('transform', `translate(0,${H - m.b + 16})`).selectAll('text').data(rows).join('text').attr('x', (d) => x(d.datum)).attr('text-anchor', 'middle').text((d) => F.day(d.datum));
  const grad = svg.append('defs').append('linearGradient').attr('id', 'bs-area-g').attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  grad.append('stop').attr('offset', '0%').style('stop-color', 'var(--bs-accent)').style('stop-opacity', 0.45);
  grad.append('stop').attr('offset', '100%').style('stop-color', 'var(--bs-accent)').style('stop-opacity', 0);
  svg.append('path').datum(rows).attr('fill', 'url(#bs-area-g)').attr('d', d3.area().x((d) => x(d.datum)).y0(H - m.b).y1((d) => y(d.predane_ks)).curve(d3.curveMonotoneX));
  svg.append('path').datum(rows).attr('class', 'bs-line').attr('fill', 'none').style('stroke', 'var(--bs-accent)').attr('stroke-width', 3).attr('d', d3.line().x((d) => x(d.datum)).y((d) => y(d.predane_ks)).curve(d3.curveMonotoneX));
  svg.append('g').selectAll('circle').data(rows).join('circle').attr('class', 'bs-pt').attr('cx', (d) => x(d.datum)).attr('cy', (d) => y(d.predane_ks)).attr('r', 5)
    .style('fill', 'var(--color-panel)').style('stroke', 'var(--bs-accent)').attr('stroke-width', 2.5);
  const tip = d3.select(el).append('div').attr('class', 'bs-tip').style('display', 'none');
  svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (d) => x(d.datum) - 24).attr('width', 48).attr('y', 0).attr('height', H).style('fill', 'transparent')
    .on('pointermove', (ev, d) => {
      tip.style('display', null).selectAll('*').remove();
      tip.append('div').style('font-weight', '700').text(`${F.weekday(d.datum)} ${F.day(d.datum)}`);
      tip.append('div').text(`${F.pcs(d.predane_ks)}, ≈ ${F.kc(d.trzba_kc)}`);
      const tw = tip.node().offsetWidth;
      tip.style('left', Math.min(Math.max(0, x(d.datum) - tw / 2), W - tw) + 'px').style('top', Math.max(0, y(d.predane_ks) - 58) + 'px');
    })
    .on('pointerleave', () => tip.style('display', 'none'));
  if (rows.length < 3) el.append(window.bsEl('div', 'bs-msg', 'Krivka sa bude dopĺňať s každým ďalším dňom sledovania.'));
});

// ---------- najpredávanejšie produkty
window.bsTopAll = false;
dash.draw('top_note', (el) => {
  const s = dash.data('top');
  el.textContent = s.status === 'ok' && s.data ? `${window.bsF.num(s.data.length)} produktov s predajom v období` : '—';
});
dash.draw('top', (tbody) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('top');
  tbody.replaceChildren();
  const msg = (t) => { const tr = tbody.insertRow(); const c = tr.insertCell(); c.colSpan = 6; c.className = 'bs-msg'; c.textContent = t; };
  if (s.status === 'error') return msg('Predaj sa nepodarilo načítať.');
  if (s.status !== 'ok' || !s.data) return msg('Načítavam…');
  if (!s.data.length) return msg('V tomto období sa zatiaľ nič nepredalo.');
  const max = s.data[0].predane_ks || 1;
  s.data.slice(0, window.bsTopAll ? 40 : 10).forEach((r, i) => {
    const tr = tbody.insertRow(); tr.dataset.key = encodeURIComponent(r.produkt_url);
    tr.insertCell().append(E('span', 'bs-rank', String(i + 1)));
    const c = tr.insertCell();
    c.append(window.bsLink(r.nazov, r.produkt_url, 'bs-pname'));
    const meta = [r.podkategorie ? r.podkategorie.split(' | ').slice(0, 2).join(', ') : null,
      r.varianty > 1 ? `${r.varianty} variantov` : null,
      r.cena_od != null ? (r.cena_od === r.cena_do ? F.kc(r.cena_od) : `${F.kc(r.cena_od)}–${F.kc(r.cena_do)}`) : null].filter(Boolean).join(', ');
    c.append(E('div', 'bs-pmeta', meta));
    if (r.najvacsi_pokles >= 5) c.append(E('div', 'bs-pmeta bs-warn-t', `naraz −${r.najvacsi_pokles} ks, možno veľkoobchod`));
    const bc = E('div', 'bs-barcell'); const tr2 = E('div', 'bs-track'); const f = E('div', 'bs-fill');
    f.style.width = Math.max(3, Math.round((r.predane_ks / max) * 100)) + '%'; tr2.append(f); bc.append(tr2, E('b', null, F.pcs(r.predane_ks)));
    tr.insertCell().append(bc);
    const t = tr.insertCell(); t.className = 'bs-r'; t.textContent = F.kc(r.trzba_kc);
    const st = tr.insertCell(); st.className = 'bs-r'; st.textContent = r.ks_teraz == null ? '?' : F.num(r.ks_teraz);
    const v = tr.insertCell(); v.className = 'bs-r';
    if (r.vydrzi_dni == null) v.append(E('span', 'bs-chip bs-mute', '?'));
    else if (r.ks_teraz === 0) v.append(E('span', 'bs-chip bs-bad', 'vypredané'));
    else v.append(E('span', 'bs-chip ' + (r.vydrzi_dni <= 7 ? 'bs-warn' : 'bs-ok'), F.days(r.vydrzi_dni)));
  });
});
(() => {
  const set = (all) => {
    window.bsTopAll = all;
    for (const b of document.querySelectorAll('#bs-top-all')) b.hidden = all;
    for (const b of document.querySelectorAll('#bs-top-less')) b.hidden = !all;
    dash.draw('top');
  };
  for (const b of document.querySelectorAll('#bs-top-all')) b.addEventListener('click', () => set(true));
  for (const b of document.querySelectorAll('#bs-top-less')) b.addEventListener('click', () => set(false));
})();

// ---------- podkategórie (top 5 a všetky)
(() => {
  const F = window.bsF, E = window.bsEl;
  const render = (el, limit) => {
    const s = dash.data('podkat_trzba');
    if (!window.bsState(el, s, 'Podkategórie')) return;
    el.replaceChildren();
    if (!s.data.length) { el.append(E('div', 'bs-msg', 'V tomto období sa zatiaľ nič nepredalo.')); return; }
    const max = s.data[0].trzba_kc || 1;
    for (const r of s.data.slice(0, limit)) {
      const li = E('div', 'bs-li'); li.dataset.source = 'podkat_trzba'; li.dataset.field = 'trzba_kc'; li.dataset.where = 'podkategoria=' + encodeURIComponent(r.podkategoria);
      const h = E('div', 'bs-li-h'); h.append(E('span', null, r.podkategoria), E('span', null, `${F.kc(r.trzba_kc)} (${F.pcs(r.predane_ks)})`));
      const t = E('div', 'bs-track'); const f = E('div', 'bs-fill'); f.style.width = Math.max(2, Math.round((r.trzba_kc / max) * 100)) + '%'; t.append(f);
      li.append(h, t); el.append(li);
    }
  };
  dash.draw('cats', (el) => render(el, 5));
  dash.draw('cats_all', (el) => render(el, 99));
})();

// ---------- cenové pásma
dash.draw('bands', (el) => {
  const E = window.bsEl;
  const s = dash.data('pasma');
  if (!window.bsState(el, s, 'Cenové pásma')) return;
  el.replaceChildren();
  const max = d3.max(s.data, (r) => Math.max(r.podiel_predaj, r.podiel_ponuka)) || 1;
  for (const r of s.data) {
    el.append(E('span', 'bs-note', r.pasmo));
    const bars = E('div', 'bs-band-bars');
    for (const [v, cls] of [[r.podiel_predaj, ''], [r.podiel_ponuka, ' bs-offer']]) {
      const t = E('div', 'bs-track'); const f = E('div', 'bs-fill' + cls); f.style.width = Math.max(2, Math.round((v / max) * 100)) + '%'; t.append(f); bars.append(t);
    }
    el.append(bars);
    const v = E('span'); v.style.textAlign = 'right'; v.style.lineHeight = '1.2';
    const b = E('b', null, `${r.podiel_predaj} %`); b.dataset.source = 'pasma'; b.dataset.field = 'podiel_predaj'; b.dataset.where = 'pasmo=' + encodeURIComponent(r.pasmo);
    v.append(b, E('div', 'bs-note', `${r.podiel_ponuka} %`));
    el.append(v);
  }
});

// ---------- spodný rad: posledné udalosti a top 3
dash.draw('feed_mini', (el) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('udalosti');
  if (!window.bsState(el, s, 'Udalosti')) return;
  el.replaceChildren();
  if (!s.data.length) { el.append(E('li', 'bs-msg', 'V tomto období sa pri kontrolách nič nezmenilo.')); return; }
  for (const e of s.data.slice(0, 3)) {
    const li = E('li'); li.dataset.source = 'udalosti'; li.dataset.field = 'predane_ks'; li.dataset.where = 'cas=' + encodeURIComponent(e.cas);
    const dot = e.vypredane.length ? 'bs-r' : e.naskladnene_ks ? 'bs-g' : e.ceny ? 'bs-w' : '';
    li.append(E('span', 'bs-mdot ' + dot), E('b', null, F.dtShort(e.cas)));
    const parts = [];
    if (e.predane_ks) parts.push(`${F.pcs(e.predane_ks)} predaných, ≈ ${F.kc(e.trzba_kc)}`);
    if (e.naskladnene_ks) parts.push(`naskladnené +${F.pcs(e.naskladnene_ks)}`);
    if (e.vypredane.length) parts.push(`vypredané: ${e.vypredane.slice(0, 2).join(', ')}${e.vypredane.length > 2 ? '…' : ''}`);
    if (!parts.length) parts.push(e.ceny ? `${e.ceny} zmien cien` : 'zmena v ponuke');
    li.append(E('span', e.vypredane.length ? 'bs-bad-t' : null, parts.join(', ')));
    el.append(li);
  }
});
dash.draw('top3', (el) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('top_dnes');
  if (!window.bsState(el, s, 'Rebríček')) return;
  el.replaceChildren();
  const main = s.data.filter((r) => r.kategoria === 'Stavebnice Mould King');
  const rows = (main.length ? main : s.data).slice().sort((a, b) => a.poradie - b.poradie).slice(0, 3);
  if (!rows.length) { el.append(E('li', 'bs-msg', 'Prvý zoznam pribudne pri najbližšej dennej kontrole.')); return; }
  const t = dash.data('top');
  const sold = new Map((t.status === 'ok' && t.data ? t.data : []).map((r) => [r.produkt_url, r.predane_ks]));
  for (const r of rows) {
    const li = E('li'); li.dataset.source = 'top_dnes'; li.dataset.field = 'nazov'; li.dataset.where = `kategoria=${encodeURIComponent(r.kategoria)}&poradie=${r.poradie}`;
    li.append(E('span', null, String(r.poradie)), window.bsLink(window.bsBase(r.nazov), r.url, 'bs-link'));
    li.append(E('span', null, sold.has(r.url) ? F.pcs(sold.get(r.url)) : ''));
    el.append(li);
  }
});

// ---------- predáva sa rýchlo
dash.draw('fast', (el) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('rychlo');
  if (!window.bsState(el, s, 'Zoznam')) return;
  el.replaceChildren();
  if (!s.data.length) { el.append(E('div', 'bs-msg', 'V tomto období nič také nie je: žiadny produkt s aspoň 2 predanými kusmi nemá zásobu len na pár dní.')); return; }
  for (const r of s.data) {
    const c = E('div', 'bs-fast-c'); c.dataset.source = 'rychlo'; c.dataset.field = 'predane_ks'; c.dataset.where = 'produkt_url=' + encodeURIComponent(r.produkt_url);
    c.append(window.bsLink(r.nazov, r.produkt_url, 'bs-pname'));
    c.append(E('div', 'bs-pmeta', [r.podkategorie ? r.podkategorie.split(' | ')[0] : null, r.cena_od != null ? F.kc(r.cena_od) : null].filter(Boolean).join(', ')));
    const f = E('div', 'bs-fast-f');
    f.append(E('span', null, `${F.pcs(r.predane_ks)}, ${String(r.tempo_den).replace('.', ',')} ks denne`));
    f.append(r.ks_teraz === 0 ? E('span', 'bs-chip bs-bad', 'vypredané') : E('span', 'bs-chip bs-warn', `zostáva ${F.pcs(r.ks_teraz)}`));
    c.append(f); el.append(c);
  }
});

// ---------- kontroly a udalosti (celá os)
dash.draw('feed', (el) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('udalosti');
  if (!window.bsState(el, s, 'Udalosti')) return;
  el.replaceChildren();
  if (!s.data.length) { el.append(E('li', 'bs-msg', 'V tomto období sa pri kontrolách nič nezmenilo.')); return; }
  for (const e of s.data) {
    const li = E('li'); li.dataset.source = 'udalosti'; li.dataset.field = 'predane_ks'; li.dataset.where = 'cas=' + encodeURIComponent(e.cas);
    const restock = e.naskladnene_ks > 0;
    li.append(E('span', 'bs-fdot' + (restock ? ' bs-g' : e.predane_ks ? '' : ' bs-m')));
    const h = E('div', 'bs-ev-h');
    h.append(E('b', null, F.dtShort(e.cas)));
    const parts = [];
    if (e.predane_ks) parts.push(`${F.pcs(e.predane_ks)} predaných, ≈ ${F.kc(e.trzba_kc)}`);
    if (restock) parts.push(`naskladnené +${F.pcs(e.naskladnene_ks)}`);
    if (!parts.length) parts.push(e.ceny ? 'zmeny cien' : 'zmena v ponuke');
    h.append(E('span', restock ? 'bs-ok-t' : null, parts.join(', ')));
    li.append(h);
    const b = E('div', 'bs-ev-b');
    const line = (label, items, cls) => {
      if (!items || !items.length) return;
      const row = E('span', cls); row.append(E('b', null, label + ': '), document.createTextNode(items.join(', '))); b.append(row);
    };
    line('Vypredané', e.vypredane, 'bs-bad-t');
    line('Najviac', e.najviac);
    if (restock) line('Naskladnené', [`${e.naskladnene_pol} ${e.naskladnene_pol === 1 ? 'položka' : e.naskladnene_pol < 5 ? 'položky' : 'položiek'}`]);
    if (e.ceny) line('Ceny', [`${e.ceny} zmien, z toho ${e.zdrazene} zdražení`]);
    line('Nové', e.nove, 'bs-ok-t');
    line('Zmizli z ponuky', e.zmizle);
    line('Veľký pokles naraz', e.velky_pokles, 'bs-warn-t');
    if (b.childNodes.length) li.append(b);
    el.append(li);
  }
});

// ---------- zmeny cien
dash.draw('price_note', (el) => {
  const s = dash.data('ceny');
  if (s.status !== 'ok' || !s.data) { el.textContent = '—'; return; }
  const up = s.data.filter((r) => r.po > r.pred).length;
  el.textContent = s.data.length ? `${s.data.length} zmien, ${up} zdražení` : 'žiadne zmeny';
});
dash.draw('prices', (el) => {
  const F = window.bsF, E = window.bsEl;
  const s = dash.data('ceny');
  if (!window.bsState(el, s, 'Zmeny cien')) return;
  el.replaceChildren();
  if (!s.data.length) { el.append(E('div', 'bs-msg', 'V tomto období sa ceny nemenili.')); return; }
  for (const r of s.data) {
    const row = E('div', 'bs-price'); row.dataset.source = 'ceny'; row.dataset.field = 'po'; row.dataset.where = 'kluc=' + encodeURIComponent(r.kluc);
    const l = E('div'); l.append(window.bsLink(r.nazov, r.produkt_url, 'bs-link'));
    l.append(E('div', 'bs-pmeta', F.dtShort(r.cas) + (r.variantov > 1 ? `, ${r.variantov} varianty` : '')));
    const v = E('div', 'bs-price-v');
    const up = r.po > r.pred;
    v.append(document.createTextNode(`${F.num(r.pred)} → `), E('b', up ? 'bs-bad-t' : 'bs-ok-t', F.kc(r.po)));
    v.append(E('div', 'bs-pmeta', (up ? '+' : '') + F.pct(r.zmena_pct)));
    row.append(l, v); el.append(row);
  }
});

// ---------- rebríčky e-shopu (všetky kategórie)
dash.draw('shops', (el) => {
  const E = window.bsEl;
  const s = dash.data('top_dnes');
  if (!window.bsState(el, s, 'Rebríček')) return;
  el.replaceChildren();
  if (!s.data.length) { el.append(E('div', 'bs-msg', 'Prvý zoznam pribudne pri najbližšej dennej kontrole.')); return; }
  const groups = d3.groups(s.data, (r) => r.kategoria).sort((a, b) => b[1][0].velkost - a[1][0].velkost);
  for (const [kat, items] of groups) {
    const box = E('div', 'bs-shop'); box.append(E('h3', null, kat));
    const ol = E('ol');
    for (const r of items.slice().sort((a, b) => a.poradie - b.poradie)) {
      const li = E('li'); li.dataset.source = 'top_dnes'; li.dataset.field = 'nazov'; li.dataset.where = `kategoria=${encodeURIComponent(r.kategoria)}&poradie=${r.poradie}`;
      li.append(E('span', null, String(r.poradie)), window.bsLink(window.bsBase(r.nazov), r.url, 'bs-link'));
      const mv = E('span', 'bs-move');
      if (r.vcera === 0) { mv.textContent = 'nové'; mv.classList.add('bs-ok-t'); }
      else if (r.vcera && r.vcera > r.poradie) { mv.textContent = '▲' + (r.vcera - r.poradie); mv.classList.add('bs-ok-t'); }
      else if (r.vcera && r.vcera < r.poradie) { mv.textContent = '▼' + (r.poradie - r.vcera); mv.classList.add('bs-bad-t'); }
      li.append(mv); ol.append(li);
    }
    box.append(ol); el.append(box);
  }
});

// ---------- celý katalóg
(() => {
  const F = window.bsF, E = window.bsEl;
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
  const strip = (t) => [...String(t || '').normalize('NFD')].filter((ch) => { const c = ch.charCodeAt(0); return c < 768 || c > 879; }).join('').toLowerCase();
  dash.draw('katalog', (tbody) => {
    const s = dash.data('produkty');
    tbody.replaceChildren();
    const msg = (t) => { const tr = tbody.insertRow(); const c = tr.insertCell(); c.colSpan = 5; c.className = 'bs-msg'; c.textContent = t; };
    if (s.status === 'error') return msg('Katalóg sa nepodarilo načítať.');
    if (s.status !== 'ok' || !s.data) return msg('Načítavam…');
    const q = strip(val('bs-hladat').trim()), stav = val('bs-stav'), sort = val('bs-zoradit') || 'ks';
    const nn = (v, d) => (v == null ? d : v);
    const by = {ks: (a, b) => nn(b.ks, -1) - nn(a.ks, -1), cena: (a, b) => nn(b.cena_kc, -1) - nn(a.cena_kc, -1), diely: (a, b) => nn(b.pocet_dielov, -1) - nn(a.pocet_dielov, -1), nazov: () => 0}[sort];
    const rows = s.data.filter((p) => {
      if (q && !strip(p.nazov + ' ' + (p.cislo_setu || '')).includes(q)) return false;
      if (stav === 'skladom' && !(p.ks > 0 || (p.ks == null && /^sklad/i.test(p.stav || '')))) return false;
      if (stav === 'dochadza' && !(p.ks >= 1 && p.ks <= 3)) return false;
      if (stav === 'vypredane' && p.ks !== 0) return false;
      return true;
    }).sort((a, b) => by(a, b) || a.nazov.localeCompare(b.nazov, 'sk'));
    window.bsKat = rows.length;
    if (!rows.length) return msg('Výberu nezodpovedá žiadna položka. Skús zmeniť hľadaný text alebo filter.');
    for (const p of rows) {
      const tr = tbody.insertRow(); tr.dataset.key = encodeURIComponent(p.url);
      const c = tr.insertCell(); c.append(window.bsLink(p.nazov, p.url, 'bs-link'));
      c.append(E('div', 'bs-pmeta', [p.cislo_setu, p.podkategorie ? p.podkategorie.split(' | ').join(', ') : null].filter(Boolean).join(', ')));
      const st = tr.insertCell();
      st.append(p.ks === 0 ? E('span', 'bs-chip bs-bad', 'Vypredané') : p.ks != null && p.ks <= 3 ? E('span', 'bs-chip bs-warn', 'Dochádza') : E('span', 'bs-chip bs-ok', 'Skladom'));
      const k = tr.insertCell(); k.className = 'bs-r'; k.textContent = p.ks == null ? '?' : F.num(p.ks);
      const cn = tr.insertCell(); cn.className = 'bs-r'; cn.textContent = F.kc(p.cena_kc);
      const d = tr.insertCell(); d.className = 'bs-r'; d.textContent = p.pocet_dielov ? F.num(p.pocet_dielov) : '—';
    }
  });
  dash.draw('kat_pocet', (el) => {
    const s = dash.data('produkty');
    el.textContent = s.status === 'ok' && s.data ? `${F.num(window.bsKat == null ? s.data.length : window.bsKat)} z ${F.num(s.data.length)}` : '—';
  });
  const redraw = () => { dash.draw('katalog'); dash.draw('kat_pocet'); };
  for (const id of ['bs-hladat', 'bs-stav', 'bs-zoradit']) for (const el of document.querySelectorAll('#' + id)) el.addEventListener(id === 'bs-hladat' ? 'input' : 'change', redraw);
})();
