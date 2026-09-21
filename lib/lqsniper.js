'use strict';

const I = require('./indicators');

// ---------------------------------------------------------------------------
// XAUUSD LQ SNIPER — a liquidity-sweep model.
//
//   H1/H4 BIAS → LQ (SSL if bullish / BSL if bearish) → SWEEP → CHOCH → BOS →
//   QM / OB / FVG → RETEST → BUY / SELL
//
// Every step is a plain, testable rule on the entry-TF candles:
//
//   BSL   = highest high of the last 2 swing highs      (buy-side liquidity)
//   SSL   = lowest low  of the last 2 swing lows        (sell-side liquidity)
//   Sweep (buy)  : Low  < SSL  AND Close > SSL           (stops taken, reclaimed)
//   Sweep (sell) : High > BSL  AND Close < BSL
//   CHOCH (buy)  : Close > the previous Lower High       (last swing high before the sweep)
//   CHOCH (sell) : Close < the previous Higher Low
//   BOS   (buy)  : Close > the previous swing high above that LH
//   BOS   (sell) : Close < the previous swing low below that HL
//   QM zone      : the broken LH/HL ± ATR*0.10
//   Retest       : price comes back into a zone after the BOS and reacts
//   SL           : sweep low/high ∓ ATR*0.15
//   TP1 / TP2    : Previous High (nearest unbroken swing) / BSL (or mirrored)
//
// Score /100: bias 20 · sweep 25 · CHOCH 15 · BOS 15 · displacement 10 ·
// QM/OB/FVG 10 · RR>=1:2 5.   0-59 WAIT · 60-74 SETUP · 75-84 VALID · 85+ SNIPER
// A BUY/SELL is shown only at score >= 75 AND sweep+CHOCH+BOS+retest all true.
// ---------------------------------------------------------------------------

const DEFAULTS = {
  wing: 2,
  sweepLookback: 40,       // how many bars back the sweep candle may be
  slBufferAtr: 0.15,
  zoneBufferAtr: 0.10,
  dispBodyFrac: 0.55,      // displacement candle: body >= 55% of range …
  dispRangeAtr: 1.2,       // … and range >= 1.2 ATR, in the trade direction
  retestBars: 2,           // the retest may be on any of the last N closed bars
  minTp1R: 1.0,            // "Previous High" must be at least this many R away (skip hugging swings)
  minScore: 75,
  requireSession: false,   // gate the SIGNAL on London+NY (caller supplies sessionOK)
};

const r2 = v => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);

function tierOf(score) {
  return score >= 85 ? 'SNIPER' : score >= 75 ? 'VALID' : score >= 60 ? 'SETUP' : 'WAIT';
}

function empty(reason, extra) {
  return {
    ok: false, market: 'NEUTRAL', side: null, signal: 'WAIT', tier: 'WAIT', score: 0, maxScore: 100,
    bias: { h1: null, h4: null, side: null, aligned: 'none' },
    liquidity: { ssl: null, bsl: null, swept: null, sweep: null },
    choch: { confirmed: false }, bos: { confirmed: false }, displacement: { confirmed: false },
    zones: { qm: null, ob: null, fvg: null, active: null, zone: null },
    retest: { confirmed: false }, plan: null, components: [], blockers: [reason], ...(extra || {}),
  };
}

/**
 * @param {object} p
 * @param {Array}  p.candles    entry-TF candles, chronological
 * @param {object} p.bias       { struct: 'UP'|'DOWN'|'RANGE', trend: 'UP'|'DOWN'|'NEUTRAL' }
 *                              struct = H1 market structure, trend = H4 EMA trend
 * @param {boolean} p.sessionOK optional; only used when opts.requireSession
 * @param {object} p.opts       overrides for DEFAULTS
 */
function lqSniper({ candles, bias, sessionOK = true, opts = {} }) {
  const o = { ...DEFAULTS, ...opts };
  const n = candles ? candles.length : 0;
  if (n < 60) return empty('ข้อมูลไม่พอ');
  const h1 = bias && bias.struct ? bias.struct : null;
  const h4 = bias && bias.trend ? bias.trend : null;
  const atr = I.last(I.atrSeries(candles, 14));
  if (!(atr > 0)) return empty('ATR ยังคำนวณไม่ได้');
  const price = candles[n - 1].close;
  const sw = I.swings(candles, o.wing);
  const highs = sw.highs, lows = sw.lows;

  // ---- liquidity pools (both sides, for display) -------------------------
  const pool = (arr, kind) => {
    if (arr.length < 2) return null;
    const a = arr[arr.length - 1].price, b = arr[arr.length - 2].price;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return { lo: r2(lo), hi: r2(hi), level: r2(kind === 'BSL' ? hi : lo) };
  };
  const bsl = pool(highs, 'BSL'), ssl = pool(lows, 'SSL');

  // ---- H1 / H4 bias -----------------------------------------------------
  let side = null, aligned = 'none';
  if (h1 === 'UP') { side = 'BUY'; aligned = h4 === 'DOWN' ? 'half' : 'full'; }
  else if (h1 === 'DOWN') { side = 'SELL'; aligned = h4 === 'UP' ? 'half' : 'full'; }
  else if (h4 === 'UP') { side = 'BUY'; aligned = 'half'; }
  else if (h4 === 'DOWN') { side = 'SELL'; aligned = 'half'; }
  const market = side === 'BUY' ? 'BULLISH' : side === 'SELL' ? 'BEARISH' : 'NEUTRAL';
  const biasObj = { h1, h4, side, aligned };
  if (!side) {
    return { ...empty('ยังไม่มี bias H1/H4 ชัดเจน'), bias: biasObj, liquidity: { ssl, bsl, swept: null, sweep: null }, atr: r2(atr) };
  }
  const buy = side === 'BUY';

  // ---- Sweep: Low<SSL & Close>SSL   (bear: High>BSL & Close<BSL) ---------
  let sweep = null;
  const jMin = Math.max(3, n - 1 - o.sweepLookback);
  for (let j = n - 1; j >= jMin; j--) {
    const arr = (buy ? lows : highs).filter(s => s.idx < j);
    if (arr.length < 2) continue;
    const a = arr[arr.length - 1], b = arr[arr.length - 2];
    const level = buy ? Math.min(a.price, b.price) : Math.max(a.price, b.price);
    const c = candles[j];
    const swept = buy ? (c.low < level && c.close > level) : (c.high > level && c.close < level);
    if (!swept) continue;
    let held = true;                                    // the reclaim must hold
    for (let k = j + 1; k < n; k++) {
      if (buy ? candles[k].close < level : candles[k].close > level) { held = false; break; }
    }
    if (!held) continue;
    let extreme = buy ? Infinity : -Infinity;
    for (let k = j; k < n; k++) extreme = buy ? Math.min(extreme, candles[k].low) : Math.max(extreme, candles[k].high);
    sweep = { idx: j, time: c.time, level: r2(level), extreme: r2(extreme), barsAgo: n - 1 - j,
      zone: { lo: r2(Math.min(a.price, b.price)), hi: r2(Math.max(a.price, b.price)) } };
    break;
  }

  // ---- CHOCH: Close > previous LH (bear: Close < previous HL) ------------
  let choch = { confirmed: false }, lhSwing = null;
  if (sweep) {
    const before = (buy ? highs : lows).filter(s => s.idx < sweep.idx);
    lhSwing = before.length ? before[before.length - 1] : null;
    if (lhSwing) {
      let idx = null;
      for (let k = sweep.idx; k < n; k++) {
        if (buy ? candles[k].close > lhSwing.price : candles[k].close < lhSwing.price) { idx = k; break; }
      }
      choch = { confirmed: idx != null, level: r2(lhSwing.price), idx, time: idx != null ? candles[idx].time : null };
    }
  }

  // ---- BOS: Close > the previous swing high above the LH ------------------
  let bos = { confirmed: false };
  if (choch.confirmed && lhSwing) {
    const older = (buy ? highs : lows).filter(s => s.idx < lhSwing.idx);
    let bosLevel = null;
    for (let q = older.length - 1; q >= 0 && q >= older.length - 6; q--) {
      if (buy ? older[q].price > lhSwing.price : older[q].price < lhSwing.price) { bosLevel = older[q].price; break; }
    }
    if (bosLevel != null) {
      let idx = null;
      for (let k = choch.idx; k < n; k++) {
        if (buy ? candles[k].close > bosLevel : candles[k].close < bosLevel) { idx = k; break; }
      }
      bos = { confirmed: idx != null, level: r2(bosLevel), idx, time: idx != null ? candles[idx].time : null };
    }
  }

  // ---- Displacement in the trade direction after the sweep ----------------
  let displacement = { confirmed: false };
  if (sweep) {
    for (let k = sweep.idx; k < n; k++) {
      const c = candles[k], range = c.high - c.low;
      const body = buy ? c.close - c.open : c.open - c.close;
      if (range > 0 && body >= range * o.dispBodyFrac && range >= atr * o.dispRangeAtr) { displacement = { confirmed: true, idx: k }; break; }
    }
  }

  // ---- Zones: QM (broken LH/HL ± buffer), OB, FVG -------------------------
  const zones = { qm: null, ob: null, fvg: null, active: null, zone: null };
  if (bos.confirmed && lhSwing) {
    const buf = atr * o.zoneBufferAtr;
    zones.qm = { lo: r2(lhSwing.price - buf), hi: r2(lhSwing.price + buf), mid: r2(lhSwing.price) };
    // Order block: the last opposing candle at/just before the sweep
    for (let q = sweep.idx; q >= Math.max(0, sweep.idx - 5); q--) {
      const c = candles[q];
      if (buy ? c.close < c.open : c.close > c.open) { zones.ob = { lo: r2(c.low), hi: r2(c.high), idx: q }; break; }
    }
    // FVG: the most recent 3-candle gap in the impulse after the sweep
    for (let k = n - 2; k > sweep.idx; k--) {
      const a = candles[k - 1], c = candles[k + 1];
      if (buy ? a.high < c.low : a.low > c.high) {
        zones.fvg = buy ? { lo: r2(a.high), hi: r2(c.low), idx: k } : { lo: r2(c.high), hi: r2(a.low), idx: k };
        break;
      }
    }
  }
  const cand = [['QM', zones.qm], ['FVG', zones.fvg], ['OB', zones.ob]].filter(([, z]) => z);

  // ---- Retest: price returns into a zone after the BOS and reacts ---------
  let retest = { confirmed: false };
  let activeZone = null;
  if (bos.confirmed) {
    for (const [type, z] of cand) {
      for (let k = n - 1; k >= Math.max(bos.idx + 1, n - o.retestBars); k--) {
        const c = candles[k];
        const touched = buy ? c.low <= z.hi : c.high >= z.lo;
        const held = buy ? (c.close > z.lo && c.close > c.open) : (c.close < z.hi && c.close < c.open);
        if (touched && held) { activeZone = { type, lo: z.lo, hi: z.hi }; retest = { confirmed: true, idx: k, zone: type }; break; }
      }
      if (activeZone) break;
    }
  }
  zones.active = activeZone ? activeZone.type : null;
  // pending zone to display when no retest yet: the nearest zone on the pullback side
  let showZone = activeZone;
  if (!showZone && cand.length) {
    const below = cand.filter(([, z]) => (buy ? z.hi <= price + atr : z.lo >= price - atr));
    const pick = (below.length ? below : cand).slice().sort((a, b) => Math.abs(price - (a[1].lo + a[1].hi) / 2) - Math.abs(price - (b[1].lo + b[1].hi) / 2))[0];
    showZone = { type: pick[0], lo: pick[1].lo, hi: pick[1].hi };
  }
  zones.zone = showZone;

  // ---- Plan: entry levels, SL, TP ----------------------------------------
  let plan = null;
  if (sweep) {
    const zlo = showZone ? showZone.lo : price, zhi = showZone ? showZone.hi : price;
    const levels = {
      aggressive: r2(buy ? zhi : zlo),
      normal: r2((zlo + zhi) / 2),
      conservative: r2(buy ? zlo : zhi),
    };
    const fired = retest.confirmed;
    const entry = fired ? price : levels.normal;
    const sl = buy ? sweep.extreme - atr * o.slBufferAtr : sweep.extreme + atr * o.slBufferAtr;
    const risk = Math.abs(entry - sl);
    if (risk > 0) {
      const beyond = (buy ? highs.filter(s => s.price > entry + risk * o.minTp1R) : lows.filter(s => s.price < entry - risk * o.minTp1R))
        .map(s => s.price).sort((x, y) => (buy ? x - y : y - x));
      const tp1 = beyond.length ? beyond[0] : (buy ? entry + 2 * risk : entry - 2 * risk);
      const poolLevel = buy ? (bsl ? bsl.level : null) : (ssl ? ssl.level : null);
      let tp2 = null;
      if (poolLevel != null && (buy ? poolLevel > tp1 : poolLevel < tp1)) tp2 = poolLevel;
      else { const nxt = beyond.find(v => (buy ? v > tp1 : v < tp1)); tp2 = nxt != null ? nxt : (buy ? entry + 3 * risk : entry - 3 * risk); }
      const rr1 = Math.abs(tp1 - entry) / risk, rr2 = Math.abs(tp2 - entry) / risk;
      plan = {
        entry: r2(entry), entryLevels: levels, sl: r2(sl), tp1: r2(tp1), tp2: r2(tp2),
        tpRR2: r2(buy ? entry + 2 * risk : entry - 2 * risk), tpRR3: r2(buy ? entry + 3 * risk : entry - 3 * risk),
        risk: r2(risk), rr1: r2(rr1), rr2: r2(rr2), fired,
      };
    }
  }

  // ---- Score /100 -----------------------------------------------------------
  const comps = [];
  const add = (key, name, max, earned, note) => comps.push({ key, name, max, earned, got: earned >= max, partial: earned > 0 && earned < max, note });
  add('bias', 'H1/H4 Bias', 20, aligned === 'full' ? 20 : aligned === 'half' ? 10 : 0,
    `H1 ${h1 || '—'} · H4 ${h4 || '—'} → ${market}${aligned === 'half' ? ' (H1/H4 ไม่ตรงกันเต็ม)' : ''}`);
  add('sweep', 'Liquidity Sweep', 25, sweep ? 25 : 0,
    sweep ? `กวาด ${buy ? 'SSL' : 'BSL'} ${sweep.level} แล้วปิดกลับ (${sweep.barsAgo} แท่งก่อน)`
          : `ยังไม่มีการกวาด ${buy ? 'SSL (Low<SSL & Close>SSL)' : 'BSL (High>BSL & Close<BSL)'}`);
  add('choch', 'CHOCH', 15, choch.confirmed ? 15 : 0,
    choch.confirmed ? `ปิด${buy ? 'เหนือ' : 'ใต้'} ${buy ? 'Lower High' : 'Higher Low'} ${choch.level}` : `รอปิด${buy ? 'เหนือ LH' : 'ใต้ HL'}${lhSwing ? ' ' + r2(lhSwing.price) : ''}`);
  add('bos', 'BOS', 15, bos.confirmed ? 15 : 0,
    bos.confirmed ? `ปิด${buy ? 'เหนือ' : 'ใต้'} Swing ${buy ? 'High' : 'Low'} ${bos.level}` : 'รอ BOS หลัง CHOCH');
  add('disp', 'Displacement', 10, displacement.confirmed ? 10 : 0,
    displacement.confirmed ? `แท่ง${buy ? 'ขึ้น' : 'ลง'}แรง (body ≥55% · range ≥1.2×ATR)` : 'ยังไม่มีแท่ง displacement');
  // zone: full points when two zones stack (confluence), part when only one exists
  let zonePts = 0, zoneNote = 'ยังไม่มีโซน QM/OB/FVG (ต้องหลัง BOS)';
  if (cand.length) {
    const stack = cand.some(([, a], i) => cand.some(([, b], j) => i !== j && a.lo <= b.hi + atr * 0.5 && b.lo <= a.hi + atr * 0.5));
    zonePts = stack ? 10 : 6;
    zoneNote = `${cand.map(([t]) => t).join(' + ')}${stack ? ' — โซนซ้อนกัน (confluence)' : ' — โซนเดี่ยว'}`;
  }
  add('zone', 'QM / OB / FVG', 10, zonePts, zoneNote);
  const rrOk = !!(plan && plan.rr2 >= 2);
  add('rr', 'RR ≥ 1:2', 5, rrOk ? 5 : 0, plan ? `RR TP1 1:${plan.rr1} · TP2 1:${plan.rr2}` : 'ยังไม่มีแผน');

  const score = comps.reduce((s, c) => s + c.earned, 0);
  const tier = tierOf(score);

  // ---- Signal gate -------------------------------------------------------
  const blockers = [];
  if (!sweep) blockers.push(`ยังไม่เกิด Liquidity Sweep (${buy ? 'SSL' : 'BSL'})`);
  else if (!choch.confirmed) blockers.push('รอ CHOCH');
  else if (!bos.confirmed) blockers.push('รอ BOS');
  else if (!retest.confirmed) blockers.push('รอ Retest โซน QM/OB/FVG');
  if (score < o.minScore) blockers.push(`คะแนน ${score} < ${o.minScore}`);
  if (o.requireSession && sessionOK === false) blockers.push('นอกเวลาเทรด (London+NY)');
  if (plan && (buy ? price <= plan.sl : price >= plan.sl)) blockers.push('ราคาหลุด SL แล้ว — เซ็ตอัพเสีย');
  if (!plan && sweep) blockers.push('คำนวณแผนไม่ได้ (risk = 0)');

  const fire = !!(sweep && choch.confirmed && bos.confirmed && retest.confirmed && plan && score >= o.minScore && blockers.length === 0);

  return {
    ok: true, market, side, signal: fire ? side : 'WAIT', tier, score, maxScore: 100,
    bias: biasObj,
    liquidity: { ssl, bsl, swept: sweep ? (buy ? 'SSL' : 'BSL') : null, sweep },
    choch, bos, displacement, zones, retest, plan,
    components: comps, blockers, atr: r2(atr),
  };
}

module.exports = { lqSniper, tierOf, DEFAULTS };
