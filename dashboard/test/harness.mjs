// Spoločné prostredie testov: načíta calcs.js s náhradným `dash` a skutočným d3.
import fs from 'fs';
import path from 'path';
import {createRequire} from 'module';
const here = path.dirname(new URL(import.meta.url).pathname);
const require = createRequire(process.env.NODE_MODULES || '/tmp/domtest/node_modules/');
export const d3 = require('d3');
export const fixture = JSON.parse(fs.readFileSync(path.join(here, 'fixture-prehlad.json'), 'utf8'));
export const ORDER = ['kpi', 'dni', 'top', 'rychlo', 'podkat_trzba', 'pasma', 'udalosti', 'ceny', 'top_dnes'];

export function computeAll(obdobie, win = {}) {
  const loaders = {}, calcs = {};
  win.d3 = d3;
  win.dash = {loader: (id, o) => (loaders[id] = o.fn), calc: (id, o) => (calcs[id] = o), params: () => ({obdobie})};
  const src = fs.readFileSync(path.join(here, '..', 'calcs.js'), 'utf8');
  new Function('window', 'dash', 'd3', src)(win, win.dash, d3);
  const data = {};
  for (const k in loaders) data[k] = loaders[k]({answer: fixture}).rows;
  for (const k of ORDER) { const c = calcs[k]; data[k] = c.fn(...c.inputs.map((i) => data[i])); }
  return {data, win};
}
