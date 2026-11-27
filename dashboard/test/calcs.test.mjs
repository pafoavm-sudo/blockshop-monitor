import assert from 'assert/strict';
import {computeAll} from './harness.mjs';

const run = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '-', e.message); process.exitCode = 1; } };
const kpi = (ob) => computeAll(ob).data.kpi[0];

run('30d sa pri 2,1 dňa dát rovná celému obdobiu', () => {
  const a = kpi('30d'), b = kpi('all');
  assert.equal(a.obdobie, '30d');
  assert.equal(a.predane_ks, b.predane_ks);
  assert.equal(a.trzba_kc, b.trzba_kc);
});
run('bez úplného predchádzajúceho obdobia sa percento neukáže', () => {
  for (const ob of ['7d', '30d', 'all']) assert.equal(kpi(ob).zmena_ks_pct, null, ob);
});
run('dnes oproti včerajšku do rovnakého času', () => {
  const k = kpi('dnes');
  assert.equal(k.predane_ks, 56);
  assert.equal(k.predane_pred, 25);
  assert.equal(k.zmena_ks_pct, 124);
});
run('veľký pokles sa počíta po položkách, nie súčtom variantov', () => {
  const u = computeAll('all').data.udalosti;
  const e1534 = u.find((e) => e.cas === '2026-11-25 15:34');
  assert.ok(!e1534.velky_pokles.some((s) => s.includes('MINI LUXURY CAR')), JSON.stringify(e1534.velky_pokles));
  const e1319 = u.find((e) => e.cas === '2026-11-26 13:19');
  assert.ok(e1319.velky_pokles.some((s) => s.includes('Viper') && s.includes('−11')));
  const mini = computeAll('all').data.top.find((r) => r.nazov.includes('MINI LUXURY CAR'));
  assert.ok(mini.najvacsi_pokles < 5, String(mini.najvacsi_pokles));
});
