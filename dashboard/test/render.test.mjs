// Vykreslí stránku v jsdom so skutočnými dátami a overí štruktúru nového rozloženia.
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import {createRequire} from 'module';
import {d3, fixture, ORDER} from './harness.mjs';
const require = createRequire(process.env.NODE_MODULES || '/tmp/domtest/node_modules/');
const {JSDOM} = require('jsdom');
const here = path.dirname(new URL(import.meta.url).pathname);
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8');

function render(obdobie, fx = fixture) {
  const dom = new JSDOM(`<!doctype html><body><div id='dash-root'>${read('index.html')}</div></body>`, {runScripts: 'outside-only'});
  const w = dom.window;
  w.SVGElement.prototype.getComputedTextLength = () => 40;
  const loaders = {}, calcs = {}, draws = {}, onData = [], errors = [], data = {};
  let params = {obdobie};
  const compute = () => {
    for (const k in loaders) data[k] = loaders[k]({answer: fx}).rows;
    for (const k of ORDER) { const c = calcs[k]; data[k] = c.fn(...c.inputs.map((i) => data[i])); }
  };
  const run = (name) => { for (const el of w.document.querySelectorAll(`[data-draw='${name}']`)) { try { draws[name](el); } catch (e) { errors.push(`${name}: ${e.message}`); } } };
  const runAll = () => { onData.forEach((f) => f()); Object.keys(draws).forEach(run); };
  w.d3 = d3;
  w.dash = {
    loader: (id, o) => (loaders[id] = o.fn), calc: (id, o) => (calcs[id] = o),
    draw: (name, fn) => (fn ? (draws[name] = fn) : run(name)),
    data: (id) => (data[id] ? {status: 'ok', data: data[id]} : {status: 'loading', data: []}),
    params: () => params, setParams: (p) => { params = {...params, ...p}; compute(); runAll(); },
    onData: (fn) => { onData.push(fn); fn(); }, colors: ['#7c5cff'],
  };
  for (const f of ['calcs.js', 'draw.js']) { try { w.eval(read(f)); } catch (e) { errors.push(`${f}: ${e.message}`); } }
  compute(); runAll();
  return {w, doc: w.document, data, errors};
}

const run = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '-', e.message); process.exitCode = 1; } };

run('všetky obdobia sa vykreslia bez chýb', () => {
  for (const ob of ['dnes', '7d', '30d', 'all']) assert.deepEqual(render(ob).errors, [], ob);
});
run('prepínač má 4 obdobia', () => {
  const {doc} = render('all');
  assert.deepEqual([...doc.querySelectorAll('[data-obdobie]')].map((b) => b.getAttribute('data-obdobie')), ['dnes', '7d', '30d', 'all']);
});
run('bočné menu vedie na 6 existujúcich častí', () => {
  const {doc} = render('all');
  const hrefs = [...doc.querySelectorAll('.bs-nav a')].map((a) => a.getAttribute('href'));
  assert.deepEqual(hrefs, ['#prehlad', '#produkty', '#sklad', '#udalosti', '#rebricky', '#kategorie']);
  for (const h of hrefs) assert.ok(doc.getElementById(h.slice(1)), h);
});
run('top 10, po kliknutí všetky (max 40)', () => {
  const {doc, data, w} = render('all');
  assert.equal(doc.querySelectorAll('[data-draw=top] tr').length, 10);
  doc.getElementById('bs-top-all').dispatchEvent(new w.Event('click'));
  assert.equal(doc.querySelectorAll('[data-draw=top] tr').length, Math.min(40, data.top.length));
});
run('spodný rad: 3 posledné udalosti a top 3 rebríčka', () => {
  const {doc} = render('all');
  assert.equal(doc.querySelectorAll('[data-draw=feed_mini] li').length, 3);
  assert.equal(doc.querySelectorAll('[data-draw=top3] li').length, 3);
});
run('krivka má bod za každý deň', () => {
  const {doc, data} = render('all');
  assert.ok(doc.querySelector('[data-draw=krivka] path.bs-line'));
  assert.equal(doc.querySelectorAll('[data-draw=krivka] circle.bs-pt').length, data.dni.length);
});
run('percento len pri úplnom predchádzajúcom období', () => {
  assert.equal(render('all').doc.querySelector('[data-draw=h_zmena]').hidden, true);
  const d = render('dnes').doc.querySelector('[data-draw=h_zmena]');
  assert.equal(d.hidden, false);
  assert.ok(d.textContent.includes('124'), d.textContent);
});
run('prázdny rebríček e-shopu ukáže správu, nie chybu', () => {
  const r = render('all', {...fixture, najpredavanejsie: []});
  assert.deepEqual(r.errors, []);
  assert.ok(r.doc.querySelector('[data-draw=top3]').textContent.includes('Prvý zoznam'));
  assert.ok(r.doc.querySelector('[data-draw=shops]').textContent.includes('Prvý zoznam'));
});
run('Dnes tesne po polnoci bez zmien: nuly a žiadne chyby', () => {
  const fx = {...fixture, suhrn: [...fixture.suhrn, {...fixture.suhrn[fixture.suhrn.length - 1], cas: '2026-11-27 00:10'}]};
  const r = render('dnes', fx);
  assert.deepEqual(r.errors, []);
  assert.equal(r.doc.querySelector('[data-draw=h_ks]').textContent, '0');
  assert.ok(r.doc.querySelector('[data-draw=top]').textContent.includes('nič nepredalo'));
});
