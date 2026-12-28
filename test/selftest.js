'use strict';

// Deterministic sanity checks for the indicator + strategy math.
// Run: node test/selftest.js

const I = require('../lib/indicators');
const S = require('../lib/strategy');

let pass = 0, fail = 0;
const approx = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.error(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

// ---- EMA ----------------------------------------------------------------
{
  const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const e = I.emaSeries(v, 3);
  check('ema: null before seed', e[0] === null && e[1] === null);
  check('ema: SMA seed at period-1', approx(e[2], 2)); // (1+2+3)/3
  // next: 4*0.5 + 2*0.5 = 3
  check('ema: recursive step', approx(e[3], 3));
  check('ema: too-short returns all null', I.emaSeries([1, 2], 5).every(x => x === null));
}

// ---- SMA --------------------------------------------------------------
{
  const s = I.smaSeries([2, 4, 6, 8, 10], 2);
  check('sma: seed', approx(s[1], 3));
  check('sma: rolling', approx(s[4], 9));
}

// ---- RSI (Wilder) --------------------------------------------------
{
  // Classic Wilder textbook series (from "New Concepts in Technical Trading
  // Systems"), first RSI value should be ~70.53.
  const closes = [
    44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42,
    45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28,
  ];
  const r = I.rsiSeries(closes, 14);
  check('rsi: null before period', r[13] === null);
  check('rsi: first value ~70.53', approx(r[14], 70.53, 0.5), `got ${r[14]}`);
  check('rsi: all-up series → 100', I.rsiSeries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 14).pop() === 100);
  check('rsi: flat series → 50', I.rsiSeries(new Array(20).fill(5), 14).pop() === 50);
}

// ---- ATR ---------------------------------------------------------
{
  // Build candles with a constant true range of 2 → ATR must converge to 2.
  const candles = [];
  let base = 100;
  for (let i = 0; i < 40; i++) {
    candles.push({ time: String(i), open: base, high: base + 1, low: base - 1, close: base });
    // next candle's close == this close so TR = high-low = 2 each bar
  }
  const a = I.atrSeries(candles, 14);
  check('atr: null before seed', a[14 - 1] === null);
  check('atr: seed index set', a[14] != null);
  check('atr: constant TR → ATR≈2', approx(I.last(a), 2, 1e-9), `got ${I.last(a)}`);
}

// ---- ADX ------------------------------------------------------------
{
  // Pure uptrend: each bar strictly higher → +DI should dominate, ADX high.
  const up = [];
  let p = 100;
  for (let i = 0; i < 60; i++) { up.push({ time: String(i), open: p, high: p + 2, low: p + 0.5, close: p + 1.5 }); p += 1.5; }
  const adxUp = I.adxLatest(up, 14);
  check('adx: returns object on trend', adxUp && isFinite(adxUp.adx));
  check('adx: +DI > -DI in uptrend', adxUp.plusDI > adxUp.minusDI, `${adxUp.plusDI} vs ${adxUp.minusDI}`);
  check('adx: strong trend → ADX high', adxUp.adx > 40, `got ${adxUp.adx}`);
  check('adx: null when too short', I.adxLatest(up.slice(0, 10), 14) === null);

  // Choppy: alternating → ADX low.
  const chop = [];
  for (let i = 0; i < 80; i++) {
    const hi = i % 2 === 0 ? 101 : 100.5;
    const lo = i % 2 === 0 ? 99.5 : 99;
    chop.push({ time: String(i), open: 100, high: hi, low: lo, close: i % 2 === 0 ? 100.6 : 99.6 });
  }
  const adxChop = I.adxLatest(chop, 14);
  check('adx: choppy market → ADX low', adxChop.adx < 30, `got ${adxChop.adx}`);
}

// ---- MACD -------------------------------------------------------
{
  const closes = [];
  for (let i = 0; i < 80; i++) closes.push(100 + Math.sin(i / 5) * 5 + i * 0.1);
  const m = I.macd(closes);
  check('macd: returns object', m && isFinite(m.macd) && isFinite(m.signal));
  check('macd: histogram = macd - signal', approx(m.histogram, m.macd - m.signal, 1e-9));
  check('macd: null when too short', I.macd([1, 2, 3]) === null);
}

// ---- swings / structure -----------------------------------------
{
  const c = [];
  // deliberate zigzag: up to 110, down to 95, up to 120
  const path = [100, 103, 107, 110, 108, 104, 99, 95, 98, 104, 111, 117, 120, 118, 121];
  path.forEach((v, i) => c.push({ time: String(i), open: v, high: v + 0.5, low: v - 0.5, close: v }));
  const sw = I.swings(c, 2);
  check('swings: found highs', sw.highs.length >= 1);
  check('swings: found lows', sw.lows.length >= 1);
  check('swings: last wing candles excluded', sw.highs.every(h => h.idx <= c.length - 1 - 2));

  const st = I.marketStructure(c, 2);
  check('structure: returns a trend label', ['UP', 'DOWN', 'RANGE'].includes(st.trend));
}

// ---- bollinger ------------------------------------------------
{
  const flat = new Array(30).fill(50);
  const b = I.bollinger(flat, 20, 2);
  check('bollinger: zero variance → bands collapse', approx(b.upper, 50) && approx(b.lower, 50));
}

// ---- price-action primitives --------------------------------
{
  const hammer = { open: 100, high: 100.3, low: 97, close: 100.1 };
  check('rejection: bullish hammer detected', I.isBullishRejection(null, hammer));
  const star = { open: 100, high: 103, low: 99.8, close: 100 };
  check('rejection: bearish shooting star detected', I.isBearishRejection(null, star));
  const doji = { open: 100, high: 101, low: 99, close: 100 };
  check('rejection: doji is neither', !I.isBullishRejection(null, doji) && !I.isBearishRejection(null, doji));
}

// ---- strategy end-to-end (XAUUSD Smart Entry) ---------------
{
  const mk = (nBars, startP, stepP, noiseAmp = 0.3) => {
    const arr = [];
    let p = startP;
    for (let i = 0; i < nBars; i++) {
      const close = p + Math.sin(i / 3) * Math.abs(stepP || 1) * noiseAmp;
      arr.push({ time: `2024-01-01 ${String(i % 24).padStart(2, '0')}:00:00`, open: p,
        high: Math.max(p, close) + Math.abs(stepP || 1) * 0.2, low: Math.min(p, close) - Math.abs(stepP || 1) * 0.2, close });
      p += stepP;
    }
    return arr;
  };
  const call = (interval, e, s, t) => S.analyze({ assetKey: 'XAU', interval, entryCandles: e, structureCandles: s, trendCandles: t });

  // Clean uptrend on all three TFs.
  const up = call('15min', mk(320, 2000, 0.8), mk(320, 1950, 1.2), mk(320, 1900, 1.6));
  check('strategy: uptrend → BUY direction', up.signal.direction === 'BUY', JSON.stringify(up.signal.checklist));
  check('strategy: score in 0..9', up.signal.score >= 0 && up.signal.score <= 9);
  check('strategy: H4 trend row scored +2', up.signal.checklist[0].got === true);
  check('strategy: has levels when direction set', up.levels.entry != null && isFinite(up.levels.sl) && isFinite(up.levels.tp));
  if (up.levels.sl != null) check('strategy: BUY sl < entry < tp', up.levels.sl < up.levels.entry && up.levels.entry < up.levels.tp, JSON.stringify(up.levels));

  // Clean downtrend.
  const dn = call('15min', mk(320, 2000, -0.8), mk(320, 2050, -1.2), mk(320, 2100, -1.6));
  check('strategy: downtrend → SELL direction', dn.signal.direction === 'SELL', JSON.stringify(dn.signal.checklist));
  if (dn.levels.sl != null) check('strategy: SELL tp < entry < sl', dn.levels.tp < dn.levels.entry && dn.levels.entry < dn.levels.sl, JSON.stringify(dn.levels));

  // Flat trend TF → no direction, no trade.
  const flat = mk(320, 2000, 0);
  const fr = call('15min', flat, flat, flat);
  check('strategy: flat trend TF → no direction', fr.signal.direction === null);
  check('strategy: flat → not tradable', fr.signal.tradable === false);
  check('strategy: flat → tier NO_TRADE', fr.signal.tier === 'NO_TRADE');

  // Trend TF up but structure TF down → H1 Structure row must NOT score,
  // so the setup can't reach STRONG on trend alone.
  const conflict = call('15min', mk(320, 2000, 0.8), mk(320, 2100, -1.2), mk(320, 1900, 1.6));
  const h1row = conflict.signal.checklist.find(c => c.name === 'H1 Structure');
  check('strategy: conflicting H1 structure → row not scored', h1row && h1row.got === false, JSON.stringify(h1row));

  // maxScore / shape sanity for downstream consumers.
  check('strategy: signal shape', up.signal.maxScore === 9 && up.signal.checklist.length === 7 && Array.isArray(up.signal.reasons) && up.signal.reasons.length >= 7);
  check('strategy: checklist names', ['H4 Trend','H1 Structure','Action Zone','Breakout','Pullback','QM Pattern','Price Action'].every((nm,ix)=>up.signal.checklist[ix].name===nm), JSON.stringify(up.signal.checklist.map(c=>c.name)));
  check('strategy: playbook block present', up.playbook && 'breakout' in up.playbook && 'pullback' in up.playbook && 'actionZone' in up.playbook && 'qm' in up.playbook);
  check('strategy: institutional (BUY) → ACCUMULATION', up.institutional && up.institutional.state === 'ACCUMULATION' && up.institutional.side === 'BUY' && up.institutional.maxScore === 100 && up.institutional.components.length === 6 && up.institutional.checklist.length === 7, JSON.stringify(up.institutional && up.institutional.tier));
  check('strategy: institutional score 0..100', up.institutional.score >= 0 && up.institutional.score <= 100);
  check('strategy: institutional has MA stack + MACD + POC + entryPlan', up.institutional.maStack && ['UP','DOWN','MIXED','NA'].includes(up.institutional.maStack.dir) && 'macd' in up.institutional && 'poc' in up.institutional && 'entryPlan' in up.institutional);
  check('strategy: entrySignal present with fire flag', up.institutional.entrySignal && typeof up.institutional.entrySignal.fire === 'boolean' && 'armed' in up.institutional && 'adx' in up.institutional);
  check('strategy: entrySignal not firing → has blockers list', up.institutional.entrySignal.fire === false ? Array.isArray(up.institutional.entrySignal.blockers) : (up.institutional.entrySignal.entry != null && up.institutional.entrySignal.sl != null));

  // Per-TF entry-trigger reliability: backtest found real edge only on H4/M30.
  const up4h = S.analyze({ assetKey: 'XAU', interval: '4h', entryCandles: mk(320, 2000, 0.8), structureCandles: mk(320, 1950, 1.2), trendCandles: mk(320, 1900, 1.6) });
  const up1h = S.analyze({ assetKey: 'XAU', interval: '1h', entryCandles: mk(320, 2000, 0.8), structureCandles: mk(320, 1950, 1.2), trendCandles: mk(320, 1900, 1.6) });
  check('strategy: 4h entrySignal marked reliable', up4h.institutional.entrySignal.reliable === true);
  check('strategy: 1h entrySignal marked unreliable (no backtested edge)', up1h.institutional.entrySignal.reliable === false);
  check('strategy: entryOpts override wins over per-TF default', S.analyze({ assetKey:'XAU', interval:'1h', entryCandles: mk(320,2000,0.8), structureCandles: mk(320,1950,1.2), trendCandles: mk(320,1900,1.6), entryOpts:{ reliable:true } }).institutional.entrySignal.reliable === true);
  check('strategy: indicators expose POC', 'poc' in up.indicators && 'volumeProfile' in up.indicators);
  check('strategy: indicators expose EMA 9/21/50/200', up.indicators.ema9 != null && up.indicators.ema21 != null && up.indicators.ema50 != null && up.indicators.ema200 != null);
  check('strategy: institutional (SELL) → DISTRIBUTION', dn.institutional && dn.institutional.state === 'DISTRIBUTION' && dn.institutional.side === 'SELL' && dn.institutional.components.length === 6 && dn.institutional.checklist.some(c => /Sweep High/.test(c.name)), JSON.stringify(dn.institutional && dn.institutional.checklist.map(c => c.name)));
  check('strategy: institutional SELL targets below price', (dn.institutional.targets || []).every(t => t.price < dn.price));
  check('strategy: institutional flat → NO_TREND', fr.institutional && fr.institutional.state === 'NO_TREND' && fr.institutional.side === null);
  // LQ Sniper is part of the analysis payload, with per-TF backtest evidence attached
  check('strategy: payload carries lqSniper (score/tier/plan fields)', up.lqSniper && typeof up.lqSniper.score === 'number' && ['WAIT', 'SETUP', 'VALID', 'SNIPER'].includes(up.lqSniper.tier) && ['BUY', 'SELL', 'WAIT'].includes(up.lqSniper.signal));
  const lqEv = iv => S.analyze({ assetKey: 'XAU', interval: iv, entryCandles: mk(320, 2000, 0.8), structureCandles: mk(320, 1950, 1.2), trendCandles: mk(320, 1900, 1.6) }).lqSniper.evidence.level;
  check('strategy: LQ evidence levels per TF (4h good, 15/30m weak, 1h none)', lqEv('4h') === 'good' && lqEv('15min') === 'weak' && lqEv('30min') === 'weak' && lqEv('1h') === 'none');
  check('strategy: session field present', up.signal.session && typeof up.signal.session.ok === 'boolean');

  // Session gate: same clean uptrend but the last bar lands at 03:00 UTC
  // (Asian) → a full setup must be held to WATCH, not STRONG.
  const asianCandles = mk(320, 2000, 0.8).map((c, i) => ({ ...c, time: '2024-01-01 03:00:00' }));
  const asia = S.analyze({ assetKey: 'XAU', interval: '15min', entryCandles: asianCandles, structureCandles: mk(320, 1950, 1.2), trendCandles: mk(320, 1900, 1.6) });
  check('strategy: out-of-session → not tradable', asia.signal.tradable === false, asia.signal.waitReason || '');

  // Prior-day levels helper
  const twoDays = [];
  for (let d = 1; d <= 2; d++) for (let h = 0; h < 24; h++)
    twoDays.push({ time: `2024-01-0${d} ${String(h).padStart(2, '0')}:00:00`, open: 100 + d, high: 105 + d, low: 95 + d, close: 100 + d + h * 0.1 });
  const pd = I.priorDayLevels(twoDays);
  check('priorDayLevels: prev day high/low', pd && pd.high === 106 && pd.low === 96, JSON.stringify(pd));

  // srZones: repeated pivots at ~the same price merge into one high-touch zone
  const zc = [];
  const zpath = [100, 103, 106, 103, 100, 103, 106.1, 103, 100.1, 103, 106, 103, 100, 103];
  zpath.forEach((v, i) => zc.push({ time: String(i), open: v, high: v + 0.3, low: v - 0.3, close: v }));
  const zones = I.srZones(zc, 2, 1.0);
  check('srZones: clusters repeated levels', zones.some(z => z.touches >= 2), JSON.stringify(zones));

  // quasimodo: LS low → high → lower low (head) → break the high → return
  const qc = [];
  const qpath = [105, 103, 100, 102, 106, 110, 108, 103, 98, 95, 99, 104, 109, 113, 112, 111];
  qpath.forEach((v, i) => qc.push({ time: String(i), open: v, high: v + 0.4, low: v - 0.4, close: v }));
  const qm = I.quasimodo(qc, 2);
  check('quasimodo: bullish QM detected', qm.bull && qm.bull.head < qm.bull.leftShoulder, JSON.stringify(qm));

  // volumeProfile: POC sits inside the range, VAL <= POC <= VAH
  const vpc = [];
  for (let i = 0; i < 60; i++) {
    const base = 100 + (i > 20 && i < 40 ? 0 : (i % 2 ? 4 : -4)); // most bars cluster near 100
    vpc.push({ time: String(i), open: base, high: base + 1.5, low: base - 1.5, close: base, volume: (i > 20 && i < 40) ? 500 : 100 });
  }
  const vp = I.volumeProfile(vpc, 20);
  check('volumeProfile: POC in range & value area ordered',
    vp && vp.val <= vp.poc && vp.poc <= vp.vah && vp.poc >= vp.lo && vp.poc <= vp.hi && vp.source === 'volume', JSON.stringify(vp));
  check('volumeProfile: null on too little data', I.volumeProfile([{ time: '0', open: 1, high: 1, low: 1, close: 1 }], 20) === null);

  // meanReversion: too little data -> no fire, has blockers
  const mrShort = S.meanReversion([{ time: '2024-01-01 00:00:00', open: 1, high: 1, low: 1, close: 1 }]);
  check('meanReversion: too little data -> no fire', mrShort.fire === false && Array.isArray(mrShort.blockers) && mrShort.blockers.length > 0);
  // ranging + oversold synthetic series should at least evaluate without throwing and report ADX/RSI
  const mrc = [];
  for (let i = 0; i < 80; i++) {
    const v = 2000 + Math.sin(i / 4) * 10 - (i > 70 ? 15 : 0);
    mrc.push({ time: `2024-01-01 ${String(i % 24).padStart(2, '0')}:00:00`, open: v, high: v + 1.5, low: v - 1.5, close: v });
  }
  const mr = S.meanReversion(mrc);
  check('meanReversion: returns rsi/adx/bb on enough data', mr.rsi != null && mr.adx != null && mr.bb && typeof mr.fire === 'boolean', JSON.stringify({ fire: mr.fire, rsi: mr.rsi, adx: mr.adx }));
}


// ---- LQ Sniper (liquidity-sweep model) --------------------------------------
{
  const { lqSniper } = require('../lib/lqsniper');
  // Build candles from [[target, bars], ...] legs; open at the leg midpoint so
  // every turning bar is a strict fractal pivot.
  const build = (start, legs) => {
    const c = []; let p = start;
    for (const [target, bars] of legs) {
      for (let i = 1; i <= bars; i++) {
        const cl = p + (target - p) * (i / bars);
        const prev = c.length ? c[c.length - 1].close : p;
        const o = (prev + cl) / 2;
        c.push({ time: `2024-03-01 ${String(Math.floor(c.length / 4) % 24).padStart(2, '0')}:${String((c.length % 4) * 15).padStart(2, '0')}:00`, open: o, high: Math.max(o, cl) + 0.5, low: Math.min(o, cl) - 0.5, close: cl });
      }
      p = target;
    }
    return c;
  };
  const legs = [[2050, 1], [2070, 6], [2055, 6], [2072, 6], [2056, 6], [2074, 6], [2057, 6],
    [2100, 6], [2060, 6], [2090, 6], [2040, 6], [2075, 6], [2041, 6], [2062, 6], [2046, 5]];
  let bull = build(2050, legs);
  const sweepIdx = bull.length - 1;
  bull[sweepIdx] = { ...bull[sweepIdx], open: 2043, high: 2048, low: 2034, close: 2046 };   // pierces SSL 2040, closes back above
  bull = bull.concat(build(bull[bull.length - 1].close, [[2088, 6], [2064, 6]]));            // CHOCH > 2062, BOS > 2075, pullback
  const last = bull.length - 1;
  bull[last] = { ...bull[last], open: 2063.0, high: 2065.5, low: 2061.6, close: 2065.0 };    // retest bar reacts off the QM zone

  const up = lqSniper({ candles: bull, bias: { struct: 'UP', trend: 'UP' } });
  check('lq: bullish chain → sweep + CHOCH + BOS + retest', up.liquidity.swept === 'SSL' && up.choch.confirmed && up.bos.confirmed && up.retest.confirmed, JSON.stringify(up.blockers));
  check('lq: bullish chain → BUY signal at score >= 75', up.signal === 'BUY' && up.score >= 75, `score ${up.score} ${up.signal}`);
  check('lq: sweep level = lowest low of last 2 swing lows', up.liquidity.sweep && Math.abs(up.liquidity.sweep.level - 2039.5) < 0.6, JSON.stringify(up.liquidity.sweep));
  check('lq: SL = sweep low − ATR×0.15, below entry; TP1 > entry', up.plan && up.plan.sl < up.plan.entry && up.plan.tp1 > up.plan.entry && Math.abs(up.plan.sl - (up.liquidity.sweep.extreme - up.atr * 0.15)) < 0.1, JSON.stringify(up.plan));
  check('lq: tier follows score bands', ['SETUP', 'VALID', 'SNIPER'].includes(up.tier) && up.tier === (up.score >= 85 ? 'SNIPER' : up.score >= 75 ? 'VALID' : 'SETUP'));
  check('lq: score is the sum of its components (max 100)', up.components.reduce((a, c) => a + c.earned, 0) === up.score && up.components.reduce((a, c) => a + c.max, 0) === 100);

  // No sweep yet (stop before the sweep candle) → must not signal
  const noSweep = lqSniper({ candles: bull.slice(0, sweepIdx - 8), bias: { struct: 'UP', trend: 'UP' } });
  check('lq: no sweep → WAIT with a sweep blocker', noSweep.signal === 'WAIT' && noSweep.blockers.some(b => /Sweep/.test(b)));
  // Sweep + CHOCH + BOS but the retest has not happened yet → still WAIT
  const preRetest = lqSniper({ candles: bull.slice(0, sweepIdx + 9), bias: { struct: 'UP', trend: 'UP' } });
  check('lq: no retest yet → WAIT (waiting for retest)', preRetest.signal === 'WAIT' && preRetest.bos.confirmed && !preRetest.retest.confirmed, JSON.stringify(preRetest.blockers));
  // No bias → WAIT
  check('lq: no H1/H4 bias → WAIT', lqSniper({ candles: bull, bias: { struct: 'RANGE', trend: 'NEUTRAL' } }).signal === 'WAIT');

  // Mirror the whole series around a constant → a bearish chain must give SELL
  const K = 4200;
  const bear = bull.map(c => ({ ...c, open: K - c.open, close: K - c.close, high: K - c.low, low: K - c.high }));
  const dn = lqSniper({ candles: bear, bias: { struct: 'DOWN', trend: 'DOWN' } });
  check('lq: bearish mirror → BSL sweep + CHOCH + BOS + retest', dn.liquidity.swept === 'BSL' && dn.choch.confirmed && dn.bos.confirmed && dn.retest.confirmed, JSON.stringify(dn.blockers));
  check('lq: bearish mirror → SELL, SL above entry, TP1 below', dn.signal === 'SELL' && dn.plan.sl > dn.plan.entry && dn.plan.tp1 < dn.plan.entry, JSON.stringify(dn.plan));
}

// ---- MA200 Fade (counter-crowd model) ---------------------------------------
{
  const { ma200Fade } = require('../lib/ma200fade');
  const I = require('../lib/indicators');
  const ts = i => `2024-03-01 ${String(8 + Math.floor(i / 12) % 12).padStart(2, '0')}:${String((i % 12) * 5).padStart(2, '0')}:00`;
  const push = (arr, close) => {
    const o = arr.length ? arr[arr.length - 1].close : close;
    arr.push({ time: ts(arr.length), open: o, high: Math.max(o, close) + 0.6, low: Math.min(o, close) - 0.6, close });
  };
  const ema = arr => I.last(I.emaSeries(arr.map(c => c.close), 200));
  // steady uptrend, price well above a rising EMA200
  const base = [];
  for (let i = 0; i < 280; i++) push(base, 2000 + i * 0.5 + 1.5 * Math.sin(i / 3));

  // BOUNCE: the crowd dumps the dip into EMA200, a hammer holds it
  const bull = base.slice();
  const e0 = ema(bull), p0 = bull[bull.length - 1].close;
  for (let i = 1; i <= 12; i++) push(bull, p0 - (p0 - (e0 + 2.5)) * (i / 12));
  const e1 = ema(bull);
  bull.push({ time: ts(bull.length), open: e1 + 3.0, high: e1 + 3.8, low: e1 - 1, close: e1 + 3.6 });
  const b = ma200Fade({ candles: bull, sessionOK: true });
  check('fade: dip into rising EMA200 + hammer → BOUNCE BUY', b.signal === 'BUY' && b.setup === 'BOUNCE', JSON.stringify(b.blockers));
  check('fade: BOUNCE plan — SL below the touch, TP1 = 1.5R above', b.plan && b.plan.sl < b.bounce.extreme && Math.abs(b.plan.rr1 - 1.5) < 0.02 && b.plan.tp2 >= b.plan.tp1, JSON.stringify(b.plan));
  check('fade: crowd read = LONG above EMA200', b.crowd === 'LONG' && b.distAtr > 0);
  const off = ma200Fade({ candles: bull, sessionOK: false });
  check('fade: fires at every hour by default (no session gate)', off.signal === 'BUY');
  const gated = ma200Fade({ candles: bull, sessionOK: false, opts: { requireSession: true } });
  check('fade: optional session gate → WAIT outside London/NY', gated.signal === 'WAIT' && gated.blockers.some(x => /นอกเวลา/.test(x)));
  const K = 5000;
  const mirror = bull.map(c => ({ ...c, open: K - c.open, close: K - c.close, high: K - c.low, low: K - c.high }));
  const s = ma200Fade({ candles: mirror, sessionOK: true });
  check('fade: mirrored series → BOUNCE SELL, SL above entry', s.signal === 'SELL' && s.setup === 'BOUNCE' && s.plan.sl > s.plan.entry && s.plan.tp1 < s.plan.entry, JSON.stringify(s.blockers));

  // STRETCH: a spike far above EMA200 then a shooting star at the new high
  const spike = base.slice();
  let p = spike[spike.length - 1].close;
  for (let i = 0; i < 12; i++) { p += 3; push(spike, p); }
  spike.push({ time: ts(spike.length), open: p, high: p + 6, low: p - 0.3, close: p - 0.2 });
  const st = ma200Fade({ candles: spike, sessionOK: true });
  check('fade: STRETCH is detected but does not fire by default (backtest-negative)', st.stretch.ready && st.signal === 'WAIT' && st.blockers.some(x => /STRETCH/.test(x)), JSON.stringify(st.blockers));
  const st2 = ma200Fade({ candles: spike, sessionOK: true, opts: { setups: ['STRETCH'] } });
  check('fade: STRETCH enabled → SELL toward EMA200 (TP2 = EMA200)', st2.signal === 'SELL' && st2.setup === 'STRETCH' && st2.plan.sl > st2.plan.entry && Math.abs(st2.plan.tp2 - st2.ma200) < 0.01, JSON.stringify(st2.plan));
  check('fade: short history → WAIT, no throw', ma200Fade({ candles: base.slice(0, 100) }).signal === 'WAIT');

  const S = require('../lib/strategy');
  const a5 = S.analyze({ assetKey: 'XAU', interval: '5min', entryCandles: bull, structureCandles: base, trendCandles: base });
  const a15 = S.analyze({ assetKey: 'XAU', interval: '15min', entryCandles: bull, structureCandles: base, trendCandles: base });
  check('strategy: payload carries ma200Fade with evidence (M5 / M15 both unproven)', a5.ma200Fade && a5.ma200Fade.evidence.level === 'none' && a15.ma200Fade.evidence.level === 'none' && /M5/.test(a5.ma200Fade.evidence.note));
}

// ---- tfPlan.suggest: watch → confirmed by a closed reversal candle ----------
{
  const { suggest, reversalBar } = require('../lib/tfPlan');
  const L = (p, name = 'lvl') => ({ price: p, name, strength: 1 });
  const lv = { resistanceAll: [L(2010), L(2016), L(2030)], supportAll: [L(1994), L(1985), L(1970)] };
  const bar = (o, h, l, c, i = 0) => ({ time: 't' + i, open: o, high: h, low: l, close: c });
  const quiet = [bar(1999, 2001, 1998, 2000, 1), bar(2000, 2002, 1999, 2001, 2), bar(2001, 2002, 1999, 2000, 3), bar(2000, 2001, 1999, 2000, 4)];

  const w = suggest({ side: 'SELL', trade: null, waitAt: null, price: 2000, atr: 5, lv, candles: quiet });
  check('suggest: no reversal yet → watch only, no entry/SL/TP', w.kind === 'watch' && w.zone === 2010 && w.entry === undefined && w.sl === undefined && w.tp1 === undefined, JSON.stringify(w));
  check('suggest: watch zone for BUY is S1', suggest({ side: 'BUY', price: 2000, atr: 5, lv, candles: quiet }).zone === 1994);
  check('suggest: a wait zone on the wrong side of price is ignored',
    suggest({ side: 'SELL', waitAt: { price: 1990, label: 'x' }, price: 2000, atr: 5, lv, candles: quiet }).zone === 2010);

  check('reversal: bearish pin (long upper wick, close low)', reversalBar(bar(2005, 2012, 2003, 2004), null, false) === 'pin');
  check('reversal: bullish engulfing', reversalBar(bar(1995, 2003, 1994, 2002), bar(2000, 2001, 1996, 1996.5), true) === 'engulf');
  check('reversal: plain bullish bar is not a SELL reversal', reversalBar(bar(2000, 2006, 1999, 2005), null, false) === null);

  // Bearish pin wicks into R1 (2010) and closes back below → confirmed SELL.
  // candles[n-1] is the still-forming bar; the pin is the last CLOSED one.
  const pinSell = [...quiet, bar(2005, 2011, 2003, 2004, 5), bar(2004, 2005, 2003, 2004, 6)];
  const lvAfter = { resistanceAll: [L(2010), L(2016), L(2030)], supportAll: [L(1994), L(1985), L(1970)] };
  const c = suggest({ side: 'SELL', price: 2004, atr: 5, lv: lvAfter, candles: pinSell });
  check('suggest: pin at R1 → confirmed SELL, entry = pin close', c.kind === 'confirmed' && c.entry === 2004 && c.pattern === 'pin', JSON.stringify(c));
  check('suggest: confirmed SL = pin high + 0.2 ATR', Math.abs(c.sl - 2012) < 0.01, String(c.sl));
  check('suggest: confirmed TPs below entry, in order, TP1 >= 1R', c.tp1 < c.entry && c.tp2 < c.tp1 && c.rr1 >= 1, JSON.stringify(c));
  const stopped = [...quiet, bar(2005, 2011, 2003, 2004, 5), bar(2004, 2013, 2003, 2012.5, 6), bar(2012, 2013, 2011, 2012, 7)];
  check('suggest: confirmation dropped once price hit its SL', suggest({ side: 'SELL', price: 2012, atr: 5, lv: lvAfter, candles: stopped }).kind === 'watch');
  const farPin = [...quiet, bar(2005, 2006, 2003, 2004, 5), bar(2004, 2005, 2003, 2004, 6)];
  check('suggest: a pin that never reached the zone does not confirm', suggest({ side: 'SELL', price: 2004, atr: 5, lv: lvAfter, candles: farPin }).kind === 'watch');
  const forming = [...quiet, bar(2000, 2001, 1999, 2000, 5), bar(2005, 2011, 2003, 2004, 6)];
  check('suggest: the still-forming last bar is ignored', suggest({ side: 'SELL', price: 2004, atr: 5, lv: lvAfter, candles: forming }).kind === 'watch');

  const sig = suggest({ side: 'BUY', trade: { entry: 2000, sl: 1990, tp1: 2015, tp2: 2025 }, price: 2000, atr: 5, lv });
  check('suggest: a fired model signal is passed through as kind=signal', sig.kind === 'signal' && sig.entry === 2000 && sig.rr1 === 1.5);
  check('suggest: no side → no suggestion', suggest({ side: null, price: 2000, atr: 5, lv }) === null);
}

// ---- entry email --------------------------------------------------------
{
  const { entryOf, alertKey, formatAlert } = require('../lib/entryAlert');
  const plan = {
    interval: '30min', style: 'เดย์เทรด ตามเทรนด์', price: 3594.65, candleTime: '2026-12-22 07:30:00',
    trend: { word: 'ขาลง' },
    suggestion: { kind: 'confirmed', side: 'SELL', order: 'Sell', entry: 3595.07, sl: 3606.01, tp1: 3578.66, tp2: 3567.72,
      rr1: 1.5, pattern: 'pin', patternTh: 'แท่งไส้ยาว (Pin bar)', candleTime: '2026-12-22 07:30:00', zone: 3596 },
  };
  const key = alertKey('XAU', plan);
  check('email: confirmed card gives a key', key === 'XAU|30min|SELL|2026-12-22 07:30:00|3595.07', key);
  check('email: watching a zone sends nothing', alertKey('XAU', { ...plan, suggestion: { kind: 'watch', side: 'SELL', zone: 3600 } }) === null);
  check('email: stale plan sends nothing', entryOf({ ...plan, stale: true }) === null);
  const m = formatAlert({ asset: 'XAU', assetLabel: 'XAU/USD', plan, lot: 0.01 });
  check('email: subject has side, TF and entry', /ขาย XAU\/USD M30 @ 3595\.07/.test(m.subject), m.subject);
  check('email: SL loss at 0.01 lot = −$10.94', m.text.includes('−$10.94'), m.text);
  check('email: TP1 profit at 0.01 lot = +$16.41', m.text.includes('+$16.41'));

  const { tradeKey, groupByTrade } = require('../lib/entryAlert');
  const h1 = { ...plan, interval: '1h', suggestion: { ...plan.suggestion, sl: 3606.39, candleTime: '2026-12-22 07:00:00' } };
  const other = { ...plan, interval: '4h', suggestion: { ...plan.suggestion, entry: 3601 } };
  check('email: same side+entry on M30 and H1 is one trade', tradeKey('XAU', plan) === tradeKey('XAU', h1));
  const g = groupByTrade('XAU', [plan, h1, other]);
  check('email: grouped into 2 trades, M30+H1 together', g.length === 2 && g[0].plans.length === 2 && g[1].plans.length === 1);
  const gm = formatAlert({ asset: 'XAU', assetLabel: 'XAU/USD', plans: g[0].plans, lot: 0.01 });
  check('email: grouped subject names both TFs', gm.subject.includes('M30+H1'), gm.subject);
  check('email: grouped body keeps each TF SL', gm.text.includes('3606.01') && gm.text.includes('3606.39'));
}

// ---- signal journal: record "เข้าได้" once, follow it to TP1 or SL ----
{
  const J = require('../lib/journal');
  const sell = (tf, extra = {}) => ({ interval: tf, candleTime: '2026-12-27 20:00:00',
    suggestion: { kind: 'confirmed', side: 'SELL', entry: 3624.75, sl: 3642.66, tp1: 3568.18, tp2: 3550.26, rr1: 3.16, candleTime: '2026-12-27 20:00:00', ...extra } });
  const jr = [];
  J.recordSignals(jr, 'XAU', [sell('4h')], 0);
  J.recordSignals(jr, 'XAU', [sell('4h'), sell('1h', { candleTime: '2026-12-27 23:00:00' })], 0);
  check('journal: one trade, recorded once, second TF merged', jr.length === 1 && jr[0].tfs.join() === '4h,1h', JSON.stringify(jr.map(j => j.tfs)));
  check('journal: entry counted from candle close (H4 open 20:00 → 00:00)', jr[0].entryAt === Date.parse('2026-12-28T00:00:00Z'));
  J.recordSignals(jr, 'XAU', [{ interval: '4h', suggestion: { kind: 'watch', side: 'SELL', zone: 3640 } }], 0);
  check('journal: watching a zone is not recorded', jr.length === 1);

  const bar = (t, h, l, c) => ({ time: t, high: h, low: l, close: c ?? (h + l) / 2 });
  const w = { ...jr[0] };
  J.resolve(w, [bar('2026-12-27 23:55:00', 3700, 3500), bar('2026-12-28 00:00:00', 3630, 3600), bar('2026-12-28 00:05:00', 3610, 3560)], 0);
  check('journal: candles before entry ignored; TP1 hit → win', w.status === 'win' && w.r === 3.16, JSON.stringify(w));
  check('journal: TP2 still pending after TP1 only', w.tp2Hit === null);
  J.resolve(w, [bar('2026-12-28 00:10:00', 3560, 3549)], 0);
  check('journal: TP2 reached later', w.tp2Hit === true);

  const l = { ...jr[0] };
  J.resolve(l, [bar('2026-12-28 00:00:00', 3645, 3560)], 0);
  check('journal: SL and TP1 in one candle counts as a loss', l.status === 'loss' && l.r === -1);

  const o = { ...jr[0] };
  J.resolve(o, [bar('2026-12-28 00:00:00', 3630, 3610, 3612)], 0);
  check('journal: neither hit → still open, last candle re-read', o.status === 'open' && o.checkedFrom === Date.parse('2026-12-28T00:00:00Z'));
  J.resolve(o, [bar('2026-12-28 00:00:00', 3630, 3610, 3612)], o.entryAt + J.MAX_OPEN_MS + 1);
  check('journal: open past 7 days → expired at last close', o.status === 'expired' && o.r === 0.71, JSON.stringify(o));

  const sm = J.summarize([w, l, o], 'XAU');
  check('journal: summary counts', sm.closed === 2 && sm.wins === 1 && sm.losses === 1 && sm.expired === 1 && sm.sumR === 2.87, JSON.stringify(sm));
  check('journal: break-even win rate at RR 3.16 = 24%', Math.abs(sm.breakEven - 1 / 4.16) < 1e-9);
  check('journal: other asset not counted', J.summarize([w], 'BTC').total === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
