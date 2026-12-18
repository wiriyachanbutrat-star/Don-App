'use strict';
// Walk-forward check of the "zone + closed reversal candle" confirmation in
// lib/tfPlan.js suggest(): at every bar, analyse only the data up to that bar,
// take the trade when a fresh confirmation appears, then follow it forward to
// SL or TP1 (same-bar → counted as SL). Spread modelled on entry.
//
//   node scripts/confirm-check.js            (uses .cache/*.json from fetch-history.js)
//   node scripts/confirm-check.js 4h 1h      (only these TFs)

const fs = require('fs');
const path = require('path');
const { analyze, higherInterval, trendInterval } = require('../lib/strategy');
const { buildTfPlan } = require('../lib/tfPlan');

const SPREAD = 0.3;          // USD, XAU
const WINDOW = 320;          // bars handed to analyze(), as in production
const MAX_HOLD = 200;        // bars before a trade is closed at market

const cacheDir = path.join(__dirname, '..', '.cache');
const load = tf => JSON.parse(fs.readFileSync(path.join(cacheDir, tf + '.json'), 'utf8'));
const memo = {};
const get = tf => memo[tf] || (memo[tf] = load(tf));

function upTo(arr, t) {           // last index with time <= t
  let lo = 0, hi = arr.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].time <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}

function run(tf) {
  const E = get(tf), S = get(higherInterval(tf)), T = get(trendInterval(tf));
  const trades = [];
  let busyUntil = -1;
  for (let i = WINDOW; i < E.length - 1; i++) {
    if (i <= busyUntil) continue;
    const t = E[i].time;
    const si = upTo(S, t), ti = upTo(T, t);
    if (si < 60 || ti < 60) continue;
    const c = E[i];
    // bar i is the last CLOSED bar; append a flat "forming" bar at its close.
    const entryCandles = E.slice(i - WINDOW + 1, i + 1).concat([{ time: t + '+', open: c.close, high: c.close, low: c.close, close: c.close }]);
    const a = analyze({ assetKey: 'XAU', interval: tf, entryCandles, structureCandles: S.slice(Math.max(0, si - WINDOW + 1), si + 1), trendCandles: T.slice(Math.max(0, ti - WINDOW + 1), ti + 1) });
    a.recentCandles = entryCandles.slice(-60);
    const p = buildTfPlan(a);
    const g = p.suggestion;
    if (!g || g.kind !== 'confirmed' || g.barsAgo !== 1) continue;
    const buy = g.side === 'BUY';
    const entry = buy ? g.entry + SPREAD : g.entry - SPREAD;
    const risk = Math.abs(entry - g.sl);
    let r = null, j = i + 1;
    for (; j < Math.min(E.length, i + 1 + MAX_HOLD); j++) {
      const b = E[j];
      const hitSL = buy ? b.low <= g.sl : b.high >= g.sl;
      const hitTP = buy ? b.high >= g.tp1 : b.low <= g.tp1;
      if (hitSL) { r = -1; break; }
      if (hitTP) { r = Math.abs(g.tp1 - entry) / risk; break; }
    }
    if (r == null) { const last = E[Math.min(E.length - 1, j)]; r = (buy ? last.close - entry : entry - last.close) / risk; }
    trades.push({ i, time: t, side: g.side, r });
    busyUntil = j;
  }
  return { tf, bars: E.length, from: E[WINDOW].time, to: E[E.length - 1].time, trades };
}

function stats(tr) {
  if (!tr.length) return { n: 0 };
  const wins = tr.filter(x => x.r > 0).length;
  const sum = tr.reduce((s, x) => s + x.r, 0);
  const gw = tr.filter(x => x.r > 0).reduce((s, x) => s + x.r, 0);
  const gl = -tr.filter(x => x.r < 0).reduce((s, x) => s + x.r, 0);
  return { n: tr.length, win: Math.round((wins / tr.length) * 100) + '%', avgR: +(sum / tr.length).toFixed(2), pf: gl ? +(gw / gl).toFixed(2) : null };
}

const tfs = process.argv.slice(2).length ? process.argv.slice(2) : ['5min', '15min', '30min', '1h', '4h'];
for (const tf of tfs) {
  const t0 = Date.now();
  const res = run(tf);
  const tr = res.trades, h = tr.length >> 1;
  console.log(`${tf.padEnd(5)} ${res.from.slice(0, 10)} → ${res.to.slice(0, 10)}  all ${JSON.stringify(stats(tr))}  1st-half ${JSON.stringify(stats(tr.slice(0, h)))}  2nd-half ${JSON.stringify(stats(tr.slice(h)))}  buy ${JSON.stringify(stats(tr.filter(x => x.side === 'BUY')))} sell ${JSON.stringify(stats(tr.filter(x => x.side === 'SELL')))}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
