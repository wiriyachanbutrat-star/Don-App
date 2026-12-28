'use strict';
// Which extra confirmation tools make the plan page's "เข้าได้" (zone + closed
// reversal candle, lib/tfPlan.js suggest()) better? Walk-forward like
// confirm-check.js: every confirmed signal is found with only past data,
// followed to SL or TP1 (same bar → SL, spread on entry), and tagged with what
// each tool said at entry. Each filter is then scored on both halves of the
// history; a filter only counts as helping if BOTH halves improve.
//
//   node scripts/confirm-filters.js 4h 1h 30min 15min

const fs = require('fs');
const path = require('path');
const { analyze, higherInterval, trendInterval } = require('../lib/strategy');
const { buildTfPlan } = require('../lib/tfPlan');

const SPREAD = 0.3, WINDOW = 320, MAX_HOLD = 200;
const cacheDir = path.join(__dirname, '..', '.cache');
const memo = {};
const get = tf => memo[tf] || (memo[tf] = JSON.parse(fs.readFileSync(path.join(cacheDir, tf + '.json'), 'utf8')));
function upTo(arr, t) { let lo = 0, hi = arr.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].time <= t) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; }

function signals(tf) {
  const E = get(tf), S = get(higherInterval(tf)), T = get(trendInterval(tf));
  const out = [];
  for (let i = WINDOW; i < E.length - 1; i++) {
    const t = E[i].time, si = upTo(S, t), ti = upTo(T, t);
    if (si < 60 || ti < 60) continue;
    const c = E[i];
    const entryCandles = E.slice(i - WINDOW + 1, i + 1).concat([{ time: t + '+', open: c.close, high: c.close, low: c.close, close: c.close }]);
    const a = analyze({ assetKey: 'XAU', interval: tf, entryCandles, structureCandles: S.slice(Math.max(0, si - WINDOW + 1), si + 1), trendCandles: T.slice(Math.max(0, ti - WINDOW + 1), ti + 1) });
    a.recentCandles = entryCandles.slice(-60);
    const g = buildTfPlan(a).suggestion;
    if (!g || g.kind !== 'confirmed' || g.barsAgo !== 1) continue;
    const buy = g.side === 'BUY', dir = buy ? 'UP' : 'DOWN';
    const entry = buy ? g.entry + SPREAD : g.entry - SPREAD, risk = Math.abs(entry - g.sl);
    let r = null, j = i + 1;
    for (; j < Math.min(E.length, i + 1 + MAX_HOLD); j++) {
      const b = E[j];
      if (buy ? b.low <= g.sl : b.high >= g.sl) { r = -1; break; }
      if (buy ? b.high >= g.tp1 : b.low <= g.tp1) { r = Math.abs(g.tp1 - entry) / risk; break; }
    }
    if (r == null) { const last = E[Math.min(E.length - 1, j)]; r = (buy ? last.close - entry : entry - last.close) / risk; }
    const I = a.indicators, h = Number(t.slice(11, 13));
    const m = I.macd;
    out.push({ i, j, time: t, side: g.side, r, f: {
      trend: I.trendTF && I.trendTF.direction === dir,
      struct: I.structureTF && I.structureTF.direction === dir,
      ema200: I.ema200 != null && (buy ? c.close > I.ema200 : c.close < I.ema200),
      maStack: I.maStack && I.maStack.dir === dir,
      macd: m && (buy ? m.histogram > 0 || m.rising : m.histogram < 0 || !m.rising),
      rsiRoom: I.rsi != null && (buy ? I.rsi < 60 : I.rsi > 40),
      rsiExtreme: I.rsi != null && (buy ? I.rsi < 40 : I.rsi > 60),
      session: h >= 7 && h < 21,
      engulf: g.pattern === 'engulf',
      rr15: g.rr1 >= 1.5,
      strongZone: !!(I.srZone && (I.srZone.touches >= 3 || I.srZone.htf)),
    } });
  }
  return out;
}

// Trades taken in order, one at a time (a signal during an open trade is skipped).
function take(sig, keep) {
  const tr = []; let busy = -1;
  for (const s of sig) { if (s.i <= busy || !keep(s)) continue; tr.push(s); busy = s.j; }
  return tr;
}
function st(tr) {
  if (!tr.length) return { n: 0, avg: null, win: null };
  const sum = tr.reduce((a, x) => a + x.r, 0);
  return { n: tr.length, avg: sum / tr.length, win: tr.filter(x => x.r > 0).length / tr.length };
}
const fmt = s => s.n ? `${String(s.n).padStart(4)} ${(s.win * 100).toFixed(0).padStart(3)}% ${(s.avg >= 0 ? '+' : '') + s.avg.toFixed(2)}R` : '   0    —     —';

const FILTERS = {
  'none (as now)': () => true,
  'trend agrees': s => s.f.trend,
  'structure agrees': s => s.f.struct,
  'trend + structure': s => s.f.trend && s.f.struct,
  'EMA200 side': s => s.f.ema200,
  'MA stack': s => s.f.maStack,
  'MACD agrees': s => s.f.macd,
  'RSI has room': s => s.f.rsiRoom,
  'RSI extreme (fade)': s => s.f.rsiExtreme,
  'London/NY session': s => s.f.session,
  'engulfing only': s => s.f.engulf,
  'RR ≥ 1.5': s => s.f.rr15,
  'strong zone': s => s.f.strongZone,
  'trend+struct+EMA200': s => s.f.trend && s.f.struct && s.f.ema200,
  'all trend tools + MACD': s => s.f.trend && s.f.struct && s.f.ema200 && s.f.maStack && s.f.macd,
  'trend+struct+session': s => s.f.trend && s.f.struct && s.f.session,
};

const tfs = process.argv.slice(2).length ? process.argv.slice(2) : ['4h', '1h', '30min', '15min'];
const json = {};
for (const tf of tfs) {
  const t0 = Date.now();
  const sig = signals(tf);
  const mid = sig.length ? sig[sig.length >> 1].i : 0;
  const first = sig.filter(s => s.i < mid), second = sig.filter(s => s.i >= mid);
  const E = get(tf);
  console.log(`\n== ${tf}  ${E[WINDOW].time.slice(0, 10)} → ${E[E.length - 1].time.slice(0, 10)}  (${sig.length} signals, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  console.log('filter                      |   all: n  win  avgR |  1st half         |  2nd half         | both halves better?');
  const base = [st(take(first, () => true)), st(take(second, () => true))];
  json[tf] = {};
  for (const [name, keep] of Object.entries(FILTERS)) {
    const all = st(take(sig, keep)), a = st(take(first, keep)), b = st(take(second, keep));
    const better = name !== 'none (as now)' && a.n >= 10 && b.n >= 10 && a.avg > base[0].avg && b.avg > base[1].avg && a.avg > 0 && b.avg > 0;
    json[tf][name] = { all, first: a, second: b, better };
    console.log(`${name.padEnd(28)}| ${fmt(all)} | ${fmt(a)} | ${fmt(b)} | ${better ? 'YES' : ''}`);
  }
}
fs.writeFileSync(path.join(cacheDir, 'confirm-filters.json'), JSON.stringify(json, null, 1));
