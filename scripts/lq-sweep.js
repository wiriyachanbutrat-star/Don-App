'use strict';
// LQ Sniper research on cached history (see fetch-history.js): the spec defaults
// on every entry TF, then one-at-a-time sensitivity with an in-sample /
// out-of-sample split (first 60% / last 40% of the bars) so a "better" setting
// only counts if BOTH halves agree.      node scripts/lq-sweep.js 15min
const fs = require('fs');
const path = require('path');
const { runLqSniperBacktest } = require('../lib/backtest');

const IV = process.argv[2] || '15min';
// mirrors strategy.SIGNAL_STACK (structure TF / trend TF per entry TF)
const STRUCT = { '15min': '1h', '30min': '1h', '1h': '4h', '4h': '1day' };
const TREND = { '15min': '4h', '30min': '4h', '1h': '1day', '4h': '1week' };
const load = iv => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.cache', `${iv}.json`), 'utf8'));
const c = load(IV), s = load(STRUCT[IV]), t = load(TREND[IV]);
const cut = Math.floor(c.length * 0.6);
const parts = { ALL: c, IS: c.slice(0, cut), OOS: c.slice(cut - 300) };   // keep warm-up bars for the OOS half

const base = JSON.parse(process.argv[3] || '{}');
const variants = process.argv[4] === 'defaults' ? [['default', {}]] : [
  ['default', {}],
  ['sweepLookback 20', { lqOpts: { sweepLookback: 20 } }],
  ['sweepLookback 60', { lqOpts: { sweepLookback: 60 } }],
  ['retestBars 1', { lqOpts: { retestBars: 1 } }],
  ['retestBars 4', { lqOpts: { retestBars: 4 } }],
  ['zoneBuffer 0.25', { lqOpts: { zoneBufferAtr: 0.25 } }],
  ['zoneBuffer 0.5', { lqOpts: { zoneBufferAtr: 0.5 } }],
  ['slBuffer 0.3', { lqOpts: { slBufferAtr: 0.3 } }],
  ['slBuffer 0.5', { lqOpts: { slBufferAtr: 0.5 } }],
  ['minTp1R 0.6', { lqOpts: { minTp1R: 0.6 } }],
  ['minTp1R 1.5', { lqOpts: { minTp1R: 1.5 } }],
  ['minScore 85 (SNIPER only)', { lqOpts: { minScore: 85 } }],
  ['minScore 80', { lqOpts: { minScore: 80 } }],
  ['partial 0.7 @TP1', { partialAtTP1: 0.7 }],
  ['partial 0.3 @TP1', { partialAtTP1: 0.3 }],
  ['maxHold 192', { maxHold: 192 }],
  ['maxHold 48', { maxHold: 48 }],
  ['session gate', { requireSession: true }],
  ['BUY only', { sideFilter: 'BUY' }],
  ['SELL only', { sideFilter: 'SELL' }],
];
const fmt = r => r.error ? ' err ' : `${String(r.totalTrades).padStart(3)} ${(r.winRate == null ? '  - ' : (r.winRate * 100).toFixed(0).padStart(3) + '%')} ${String(r.expectancyR).padStart(6)} ${String(r.profitFactor).padStart(4)}`;
console.log(`${IV}: ${c.length} bars ${c[0].time.slice(0, 10)} → ${c.at(-1).time.slice(0, 10)} | IS→${c[cut].time.slice(0, 10)} | OOS after`);
console.log('variant                          ALL: N win%   exp   PF |  IS: N win%   exp   PF | OOS: N win%   exp   PF');
for (const [label, o] of variants) {
  const merged = { ...base, ...o, lqOpts: { ...(base.lqOpts || {}), ...(o.lqOpts || {}) } };
  const row = ['ALL', 'IS', 'OOS'].map(k => fmt(runLqSniperBacktest({ interval: IV, candles: parts[k], structureCandles: s, trendCandles: t, ...merged })));
  console.log(`${label.padEnd(30)} ${row[0]} | ${row[1]} | ${row[2]}`);
}
