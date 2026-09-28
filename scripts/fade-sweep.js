'use strict';
// MA200 FADE research on cached history (see fetch-history.js): defaults, then
// one-at-a-time sensitivity with an in-sample / out-of-sample split (first 60% /
// last 40%) so a "better" setting only counts if BOTH halves agree.
//                                   node scripts/fade-sweep.js 5min
const fs = require('fs');
const path = require('path');
const { runMa200FadeBacktest } = require('../lib/backtest');

const IV = process.argv[2] || '15min';
const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.cache', `${IV}.json`), 'utf8'));
const cut = Math.floor(c.length * 0.6);
const parts = { ALL: c, IS: c.slice(0, cut), OOS: c.slice(cut - 320) };   // keep warm-up bars for the OOS half

const base = JSON.parse(process.argv[3] || '{}');
const variants = process.argv[4] === 'defaults' ? [['default', {}]] : [
  ['default (BOUNCE, every hour)', {}],
  ['all 3 setups, no session', { fadeOpts: { setups: ['STRETCH', 'TRAP', 'BOUNCE'] }, requireSession: false }],
  ['BOUNCE, no session', { fadeOpts: { setups: ['BOUNCE'] }, requireSession: false }],
  ['STRETCH only', { fadeOpts: { setups: ['STRETCH'] } }],
  ['TRAP only', { fadeOpts: { setups: ['TRAP'] } }],
  ['BOUNCE only', { fadeOpts: { setups: ['BOUNCE'] } }],
  ['BOUNCE rsi 40', { fadeOpts: { setups: ['BOUNCE'], bounceRsi: 40 } }],
  ['BOUNCE rsi 50', { fadeOpts: { setups: ['BOUNCE'], bounceRsi: 50 } }],
  ['BOUNCE touch 0.6', { fadeOpts: { setups: ['BOUNCE'], bounceTouchAtr: 0.6 } }],
  ['BOUNCE tp1 1.0R', { fadeOpts: { setups: ['BOUNCE'], bounceTp1R: 1.0 } }],
  ['BOUNCE tp1 2.0R', { fadeOpts: { setups: ['BOUNCE'], bounceTp1R: 2.0 } }],
  ['BOUNCE + session', { fadeOpts: { setups: ['BOUNCE'] }, requireSession: true }],
  ['BOUNCE + TRAP', { fadeOpts: { setups: ['TRAP', 'BOUNCE'] } }],
  ['stretch 2.5', { fadeOpts: { stretchAtr: 2.5 } }],
  ['stretch 3.5', { fadeOpts: { stretchAtr: 3.5 } }],
  ['stretch 4.5', { fadeOpts: { stretchAtr: 4.5 } }],
  ['rsi 75/25', { fadeOpts: { rsiHigh: 75, rsiLow: 25 } }],
  ['rsi 65/35', { fadeOpts: { rsiHigh: 65, rsiLow: 35 } }],
  ['slBuffer 0.5', { fadeOpts: { slBufferAtr: 0.5 } }],
  ['trapBars 3', { fadeOpts: { trapBars: 3 } }],
  ['trapBars 12', { fadeOpts: { trapBars: 12 } }],
  ['trapBreak 0.6', { fadeOpts: { trapBreakAtr: 0.6 } }],
  ['priorSide 60 bars', { fadeOpts: { priorSideBars: 60 } }],
  ['partial 0.7 @TP1', { partialAtTP1: 0.7 }],
  ['maxHold 24', { maxHold: 24 }],
  ['maxHold 96', { maxHold: 96 }],
  ['session gate', { requireSession: true }],
  ['BUY only', { sideFilter: 'BUY' }],
  ['SELL only', { sideFilter: 'SELL' }],
];
const fmt = r => r.error ? ' err ' : `${String(r.totalTrades).padStart(4)} ${(r.winRate == null ? '  - ' : (r.winRate * 100).toFixed(0).padStart(3) + '%')} ${String(r.expectancyR).padStart(6)} ${String(r.profitFactor).padStart(4)}`;
console.log(`${IV}: ${c.length} bars ${c[0].time.slice(0, 10)} → ${c.at(-1).time.slice(0, 10)} | IS→${c[cut].time.slice(0, 10)} | OOS after`);
console.log('variant                         ALL:  N win%   exp   PF |  IS:  N win%   exp   PF | OOS:  N win%   exp   PF');
for (const [label, o] of variants) {
  const merged = { ...base, ...o, fadeOpts: { ...(base.fadeOpts || {}), ...(o.fadeOpts || {}) } };
  const row = ['ALL', 'IS', 'OOS'].map(k => fmt(runMa200FadeBacktest({ interval: IV, candles: parts[k], ...merged })));
  console.log(`${label.padEnd(30)} ${row[0]} | ${row[1]} | ${row[2]}`);
}
