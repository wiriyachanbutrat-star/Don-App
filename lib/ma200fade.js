'use strict';

const I = require('./indicators');

// ---------------------------------------------------------------------------
// MA200 FADE — สวนเทรนด์ของคนส่วนใหญ่ (counter-crowd) on the entry TF (M5 / M15).
//
// Most retail traders do the same two things around the 200 MA:
//   1) chase a move that is already far away from it  → they buy the top / sell the low
//   2) jump on a break of the MA200                   → they get trapped when it fails
// This model takes the other side of both, with one indicator (EMA200) plus
// ATR / RSI as rulers:
//
//   STRETCH (fade the chase)
//     SELL: the last 2 bars made the highest high of `extremeLookback` bars,
//           that high is >= stretchAtr*ATR above EMA200, RSI hit >= rsiHigh,
//           and the signal bar is a bearish rejection (pin / engulfing).
//     BUY : the mirror (lowest low, below EMA200, RSI <= rsiLow, bullish rejection).
//     SL = the extreme ± slBufferAtr*ATR · TP1 = halfway back to EMA200 · TP2 = EMA200
//
//   TRAP (fade the failed MA200 break)
//     BUY : price had been ABOVE EMA200 (>= priorSideFrac of priorSideBars),
//           the crowd sold a close >= trapBreakAtr*ATR below it, and within
//           trapBars bars price closes back above EMA200 (first close back).
//     SELL: the mirror.
//     SL = the extreme of the failed break ± buffer · TP1 = 1R · TP2 = the high/low
//     the market broke away from (or 2R if that is closer).
//
//   BOUNCE (fade the crowd that sells the dip into a rising EMA200)
//     BUY : EMA200 rising over bounceSlopeBars, price held above it for
//           >= priorSideFrac of priorSideBars, a low of the last 3 bars came
//           within bounceTouchAtr*ATR of it, RSI dipped <= bounceRsi, and the
//           signal bar is a bullish rejection closing above EMA200.
//     SELL: the mirror.
//     SL = the touch extreme ± buffer · TP1 = 1.5R · TP2 = the prior high/low (or 3R)
//
// Signals only print on the closed bar where the setup completes. No look-ahead.
// ---------------------------------------------------------------------------

const DEFAULTS = {
  maPeriod: 200,
  atrPeriod: 14,
  rsiPeriod: 14,
  // STRETCH
  stretchAtr: 3.0,
  rsiHigh: 70,
  rsiLow: 30,
  extremeLookback: 20,
  // TRAP
  trapBreakAtr: 0.3,
  trapBars: 6,
  priorSideBars: 30,
  priorSideFrac: 0.7,
  // BOUNCE
  bounceTouchAtr: 0.3,   // low within this many ATR of EMA200 counts as a touch
  bounceRsi: 45,         // crowd is selling the dip: RSI <= this (mirror for SELL)
  bounceSlopeBars: 20,   // EMA200 must slope the trade's way over this many bars
  bounceTp1R: 1.5,
  bounceTp2R: 3.0,
  // risk
  slBufferAtr: 0.2,
  minRiskAtr: 0.4,       // stop tighter than this is noise on M5
  maxRiskAtr: 4.0,       // stop wider than this = the bar was a spike, skip
  minRR: 1.0,            // TP1 must be at least this many R away
  // Which setups may FIRE a signal. All three are always computed and shown.
  // Walk-forward (scripts/fade-sweep.js, spread modelled, XAU): STRETCH and TRAP
  // lose on both M5 and M15 (gold trends — fading the chase gets run over);
  // BOUNCE + the London/NY session is the only config positive in both the
  // in-sample and out-of-sample halves (M5, +0.10R) — but it is window-dependent
  // (last 2.3 months ≈ −0.01R), so still unproven. Only BOUNCE fires by default.
  // Session gate OFF by user choice (fire at every hour): BOUNCE 24h is
  // M5 −0.03R / M15 −0.10R — the Asian hours are what the gate was removing.
  setups: ['BOUNCE'],
  requireSession: false,
};

const r2 = v => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);

function empty(reason, extra) {
  return {
    ok: false, signal: 'WAIT', side: null, setup: null, crowd: 'FLAT',
    ma200: null, distAtr: null, rsi: null, atr: null,
    stretch: null, trap: null, plan: null, watch: null, checklist: [], blockers: [reason], ...(extra || {}),
  };
}

/**
 * @param {object} p
 * @param {Array}  p.candles    entry-TF candles, chronological (>= maPeriod + 30)
 * @param {boolean} p.sessionOK optional; only used when opts.requireSession
 * @param {object} p.opts       overrides for DEFAULTS
 */
function ma200Fade({ candles, sessionOK = true, opts = {} }) {
  const o = { ...DEFAULTS, ...opts };
  const n = candles ? candles.length : 0;
  if (n < o.maPeriod + 30) return empty(`ข้อมูลไม่พอ (ต้องการ ≥ ${o.maPeriod + 30} แท่ง)`);
  const closes = candles.map(c => c.close);
  const emaArr = I.emaSeries(closes, o.maPeriod);
  const atrArr = I.atrSeries(candles, o.atrPeriod);
  const rsiArr = I.rsiSeries(closes, o.rsiPeriod);
  const ma = emaArr[n - 1], atr = atrArr[n - 1], rsi = rsiArr[n - 1];
  if (ma == null || !(atr > 0)) return empty('EMA200 / ATR ยังคำนวณไม่ได้');

  const cur = candles[n - 1], prev = candles[n - 2];
  const price = cur.close;
  const distAtr = (price - ma) / atr;
  // "The crowd" = whoever follows the MA200 side price is on.
  const crowd = distAtr > 0.25 ? 'LONG' : distAtr < -0.25 ? 'SHORT' : 'FLAT';

  // ---- STRETCH ------------------------------------------------------------
  const lb = Math.min(o.extremeLookback, n - 3);
  let hh = -Infinity, ll = Infinity;
  for (let k = n - lb; k < n; k++) { hh = Math.max(hh, candles[k].high); ll = Math.min(ll, candles[k].low); }
  const recentHigh = Math.max(cur.high, prev.high), recentLow = Math.min(cur.low, prev.low);
  const rsiMax = Math.max(...rsiArr.slice(n - 3).filter(v => v != null));
  const rsiMin = Math.min(...rsiArr.slice(n - 3).filter(v => v != null));
  const stretchSide = distAtr > 0 ? 'SELL' : 'BUY';
  const sSell = stretchSide === 'SELL';
  const extreme = sSell ? recentHigh : recentLow;
  const stretchAtr = Math.abs(extreme - ma) / atr;
  const stretch = {
    side: stretchSide,
    extreme: r2(extreme),
    stretchAtr: r2(stretchAtr),
    atExtreme: sSell ? recentHigh >= hh : recentLow <= ll,
    stretched: stretchAtr >= o.stretchAtr && (sSell ? extreme > ma : extreme < ma),
    rsiExtreme: sSell ? rsiMax >= o.rsiHigh : rsiMin <= o.rsiLow,
    rejection: sSell ? I.isBearishRejection(prev, cur) : I.isBullishRejection(prev, cur),
    triggerPrice: r2(sSell ? ma + o.stretchAtr * atr : ma - o.stretchAtr * atr),
  };
  stretch.ready = stretch.atExtreme && stretch.stretched && stretch.rsiExtreme && stretch.rejection;

  // ---- TRAP ---------------------------------------------------------------
  // Look back up to trapBars bars for the break the crowd jumped on.
  let trap = { ready: false, side: null };
  const prevSideAbove = (closes[n - 2] > emaArr[n - 2]);
  const nowAbove = price > ma;
  if (prevSideAbove !== nowAbove) {
    // A fresh cross back this bar. Did it undo a recent decisive break?
    const side = nowAbove ? 'BUY' : 'SELL';   // BUY = the break was DOWN and failed
    let breakIdx = null;
    for (let k = n - 2; k >= Math.max(1, n - 1 - o.trapBars); k--) {
      const e = emaArr[k];
      if (e == null) break;
      const beyond = side === 'BUY' ? closes[k] <= e - o.trapBreakAtr * atrArr[k] : closes[k] >= e + o.trapBreakAtr * atrArr[k];
      if (beyond) breakIdx = k;
      // stop once price was back on the original side — that's before the break
      if (side === 'BUY' ? closes[k] > e : closes[k] < e) break;
    }
    if (breakIdx != null) {
      // the first bar of this excursion across the MA
      let startIdx = breakIdx;
      while (startIdx - 1 > 0 && emaArr[startIdx - 1] != null && (side === 'BUY' ? closes[startIdx - 1] <= emaArr[startIdx - 1] : closes[startIdx - 1] >= emaArr[startIdx - 1])) startIdx--;
      const excursion = (n - 1) - startIdx;
      let onSide = 0, counted = 0, awayExtreme = side === 'BUY' ? -Infinity : Infinity;
      for (let k = startIdx - o.priorSideBars; k < startIdx; k++) {
        if (k < 0 || emaArr[k] == null) continue;
        counted++;
        if (side === 'BUY' ? closes[k] > emaArr[k] : closes[k] < emaArr[k]) onSide++;
        awayExtreme = side === 'BUY' ? Math.max(awayExtreme, candles[k].high) : Math.min(awayExtreme, candles[k].low);
      }
      let trapExtreme = side === 'BUY' ? Infinity : -Infinity;
      for (let k = startIdx; k < n; k++) trapExtreme = side === 'BUY' ? Math.min(trapExtreme, candles[k].low) : Math.max(trapExtreme, candles[k].high);
      const priorOk = counted >= o.priorSideBars * 0.8 && onSide / counted >= o.priorSideFrac;
      trap = {
        side, breakIdx, breakTime: candles[breakIdx].time, barsTrapped: excursion,
        priorSideFrac: counted ? r2(onSide / counted) : null, priorOk,
        within: excursion <= o.trapBars,
        extreme: r2(trapExtreme), awayLevel: isFinite(awayExtreme) ? r2(awayExtreme) : null,
      };
      trap.ready = priorOk && trap.within;
    }
  }

  // ---- BOUNCE -------------------------------------------------------------
  // The crowd sells the dip into a rising EMA200 (or buys the pop into a
  // falling one). Take the other side when the MA holds with a rejection bar.
  let bounce = { ready: false, side: null };
  {
    const past = emaArr[n - 1 - o.bounceSlopeBars];
    const side = past == null ? null : ma > past ? 'BUY' : ma < past ? 'SELL' : null;
    if (side) {
      const isBuy = side === 'BUY';
      let onSide = 0, counted = 0, away = isBuy ? -Infinity : Infinity;
      for (let k = n - 1 - o.priorSideBars; k < n - 3; k++) {
        if (k < 0 || emaArr[k] == null) continue;
        counted++;
        if (isBuy ? closes[k] > emaArr[k] : closes[k] < emaArr[k]) onSide++;
        away = isBuy ? Math.max(away, candles[k].high) : Math.min(away, candles[k].low);
      }
      const last3 = candles.slice(n - 3);
      const ext = isBuy ? Math.min(...last3.map(c => c.low)) : Math.max(...last3.map(c => c.high));
      const rsi3 = rsiArr.slice(n - 3).filter(v => v != null);
      bounce = {
        side,
        slopeOk: true,
        priorOk: counted > 0 && onSide / counted >= o.priorSideFrac,
        touched: isBuy ? ext <= ma + o.bounceTouchAtr * atr : ext >= ma - o.bounceTouchAtr * atr,
        held: isBuy ? price > ma : price < ma,
        crowdPanics: isBuy ? Math.min(...rsi3) <= o.bounceRsi : Math.max(...rsi3) >= 100 - o.bounceRsi,
        rejection: isBuy ? I.isBullishRejection(prev, cur) : I.isBearishRejection(prev, cur),
        extreme: r2(ext), awayLevel: isFinite(away) ? r2(away) : null,
      };
      bounce.ready = bounce.priorOk && bounce.touched && bounce.held && bounce.crowdPanics && bounce.rejection;
    }
  }

  // ---- Pick the setup + build the plan -------------------------------------
  let setup = null, side = null, plan = null;
  const buf = o.slBufferAtr * atr;
  const mkPlan = (isBuy, sl, tp1, tp2) => {
    const entry = price;
    const risk = Math.abs(entry - sl);
    if (!(risk > 0)) return null;
    return {
      entry: r2(entry), sl: r2(sl), tp1: r2(tp1), tp2: r2(tp2), risk: r2(risk),
      riskAtr: r2(risk / atr), rr1: r2(Math.abs(tp1 - entry) / risk), rr2: r2(Math.abs(tp2 - entry) / risk),
    };
  };
  if (o.setups.includes('STRETCH') && stretch.ready) {
    const isBuy = stretch.side === 'BUY';
    const sl = isBuy ? stretch.extreme - buf : stretch.extreme + buf;
    const tp2 = ma, tp1 = price + (ma - price) / 2;
    const p = mkPlan(isBuy, sl, tp1, tp2);
    if (p) { setup = 'STRETCH'; side = stretch.side; plan = p; }
  }
  if (!setup && o.setups.includes('TRAP') && trap.ready) {
    const isBuy = trap.side === 'BUY';
    const sl = isBuy ? trap.extreme - buf : trap.extreme + buf;
    const risk = Math.abs(price - sl);
    const tp1 = isBuy ? price + risk * Math.max(1, o.minRR) : price - risk * Math.max(1, o.minRR);
    const twoR = isBuy ? price + 2 * risk : price - 2 * risk;
    const away = trap.awayLevel;
    const tp2 = away != null && (isBuy ? away > twoR : away < twoR) ? away : twoR;
    const p = mkPlan(isBuy, sl, tp1, tp2);
    if (p) { setup = 'TRAP'; side = trap.side; plan = p; }
  }
  if (!setup && o.setups.includes('BOUNCE') && bounce.ready) {
    const isBuy = bounce.side === 'BUY';
    const sl = isBuy ? bounce.extreme - buf : bounce.extreme + buf;
    const risk = Math.abs(price - sl);
    const tp1 = isBuy ? price + risk * o.bounceTp1R : price - risk * o.bounceTp1R;
    const far = isBuy ? price + risk * o.bounceTp2R : price - risk * o.bounceTp2R;
    const away = bounce.awayLevel;
    const tp2 = away != null && (isBuy ? away > tp1 : away < tp1) ? away : far;
    const p = mkPlan(isBuy, sl, tp1, tp2);
    if (p) { setup = 'BOUNCE'; side = bounce.side; plan = p; }
  }

  // ---- Gate ----------------------------------------------------------------
  const blockers = [];
  if (!setup) {
    const off = [['STRETCH', stretch.ready], ['TRAP', trap.ready]].filter(([s, r]) => r && !o.setups.includes(s)).map(([s]) => s);
    if (off.length) blockers.push(`${off.join(' / ')} ครบเงื่อนไข แต่ปิดการยิงสัญญาณไว้ (backtest ติดลบ) — ดูเป็นข้อมูลเท่านั้น`);
    if (o.setups.includes('BOUNCE')) {
      if (!bounce.side) blockers.push('EMA200 แบน — ยังไม่มีทิศให้ Bounce');
      else if (!bounce.priorOk) blockers.push(`ราคายังไม่ยืน${bounce.side === 'BUY' ? 'เหนือ' : 'ใต้'} EMA200 ต่อเนื่อง (ยังไม่ใช่เทรนด์)`);
      else if (!bounce.touched) blockers.push(`รอราคาย่อมาแตะ EMA200 ~${r2(ma)}`);
      else if (!bounce.held) blockers.push('ราคาปิดทะลุ EMA200 ไปแล้ว — Bounce ไม่เกิด');
      else if (!bounce.crowdPanics) blockers.push(`แตะเส้นแล้ว รอ RSI ${bounce.side === 'BUY' ? '≤ ' + o.bounceRsi : '≥ ' + (100 - o.bounceRsi)} (คนส่วนใหญ่${bounce.side === 'BUY' ? 'เทขาย' : 'ไล่ซื้อ'})`);
      else if (!bounce.rejection) blockers.push(`รอแท่งกลับตัว${bounce.side === 'BUY' ? 'ขาขึ้น' : 'ขาลง'}ที่ EMA200`);
    }
    if (!blockers.length) blockers.push('ยังไม่ครบเงื่อนไข');
  }
  if (plan) {
    if (plan.riskAtr < o.minRiskAtr) blockers.push(`SL แคบเกินไป (${plan.riskAtr}×ATR)`);
    if (plan.riskAtr > o.maxRiskAtr) blockers.push(`SL กว้างเกินไป (${plan.riskAtr}×ATR) — แท่งกระชาก`);
    if (plan.rr1 < o.minRR && setup === 'STRETCH') blockers.push(`RR ถึง TP1 ต่ำ (1:${plan.rr1})`);
  }
  if (o.requireSession && sessionOK === false) blockers.push('นอกเวลาเทรด (London+NY)');
  const fire = !!(setup && plan && blockers.length === 0);

  // ---- Checklist (for the dashboard) ----------------------------------------
  const ck = [];
  const add = (name, got, note) => ck.push({ name, got: !!got, note });
  const sw = stretch.side === 'SELL';
  const tag = s => (o.setups.includes(s) ? '' : ' (ข้อมูล · ไม่ยิงสัญญาณ)');
  add('ฝูงชน (Crowd)', crowd !== 'FLAT', crowd === 'LONG' ? `ราคาเหนือ EMA200 ${r2(distAtr)}×ATR — คนส่วนใหญ่ถือ BUY` : crowd === 'SHORT' ? `ราคาใต้ EMA200 ${r2(-distAtr)}×ATR — คนส่วนใหญ่ถือ SELL` : 'ราคาอยู่ติด EMA200 — ยังไม่มีฝั่งชัด');
  add('Stretch ≥ ' + o.stretchAtr + '×ATR' + tag('STRETCH'), stretch.stretched, `จุด${sw ? 'สูง' : 'ต่ำ'}ล่าสุดห่าง EMA200 ${stretch.stretchAtr}×ATR (เริ่มสวนที่ ~${stretch.triggerPrice})`);
  add('New extreme', stretch.atExtreme, `${sw ? 'ทำ High สูงสุด' : 'ทำ Low ต่ำสุด'}ในรอบ ${o.extremeLookback} แท่ง`);
  add(`RSI ${sw ? '≥ ' + o.rsiHigh : '≤ ' + o.rsiLow}`, stretch.rsiExtreme, `RSI ${r2(rsi)} (3 แท่งล่าสุด ${sw ? 'สูงสุด ' + r2(rsiMax) : 'ต่ำสุด ' + r2(rsiMin)})`);
  add('แท่ง Rejection', stretch.rejection, stretch.rejection ? `${sw ? 'Shooting star / Bearish engulfing' : 'Hammer / Bullish engulfing'} ✓` : 'ยังไม่มีแท่งกลับตัว');
  add('MA200 Trap' + tag('TRAP'), trap.ready, trap.side ? `ทะลุ EMA200 ${trap.side === 'BUY' ? 'ลง' : 'ขึ้น'}แล้วกลับเข้ามาใน ${trap.barsTrapped} แท่ง${trap.priorOk ? '' : ' (ก่อนหน้ายังไม่ใช่เทรนด์ชัด)'}` : 'ไม่มีการทะลุ EMA200 ที่ล้มเหลว');
  if (bounce.side) add('MA200 Bounce' + tag('BOUNCE'), bounce.ready, `EMA200 ${bounce.side === 'BUY' ? 'ชี้ขึ้น' : 'ชี้ลง'} · ${bounce.touched ? 'แตะเส้นแล้ว' : 'ยังไม่แตะเส้น'} · ${bounce.crowdPanics ? 'คนส่วนใหญ่' + (bounce.side === 'BUY' ? 'เทขาย' : 'ไล่ซื้อ') : 'RSI ยังไม่สุด'} · ${bounce.rejection ? 'มีแท่งกลับตัว' : 'รอแท่งกลับตัว'}`);

  // Watch levels when nothing fires: where a STRETCH fade would start.
  const watch = {
    sellAbove: r2(ma + o.stretchAtr * atr),
    buyBelow: r2(ma - o.stretchAtr * atr),
    ma200: r2(ma),
  };

  return {
    ok: true, signal: fire ? side : 'WAIT', side, setup,
    crowd, ma200: r2(ma), distAtr: r2(distAtr), rsi: r2(rsi), atr: r2(atr),
    stretch, trap, bounce, plan, watch, checklist: ck, blockers,
  };
}

module.exports = { ma200Fade, DEFAULTS };
