'use strict';

// ---------------------------------------------------------------------------
// Per-timeframe trade plan — a plain-language digest of one getAnalysis()
// payload for the simple dashboard (app.html). It adds no new logic: every
// number comes from the existing models (Smart Entry, trend trigger, LQ
// Sniper, MA200 Fade). Each TF is assigned the ONE model the backtests
// support best there (see strategy.js lqEvidence / fadeEvidence /
// defaultEntryOpts), and carries its evidence level verbatim so the page
// never presents an unproven TF as "recommended".
// ---------------------------------------------------------------------------

const r2 = v => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);

const TF_LABEL = { '5min': 'M5', '15min': 'M15', '30min': 'M30', '1h': 'H1', '4h': 'H4', '1day': 'D1' };

// Which model each TF runs, and how to describe it to a non-technical reader.
const TF_MODEL = {
  '5min':  { model: 'fade',    style: 'สแกลป์ เด้ง EMA200',      hold: 'ถือไม่กี่นาที – 1 ชม.',
             how: 'ราคาย่อลงมาแตะเส้น EMA200 ที่ยังชันขึ้น (หรือเด้งขึ้นไปแตะเส้นที่ชันลง) แล้วยืนไม่หลุด → เข้าตามทางของเส้น' },
  '15min': { model: 'lq',      style: 'เดย์เทรด ล่าสภาพคล่อง',    hold: 'ถือ 1–6 ชม.',
             how: 'รอราคากวาดจุดสูง/ต่ำเดิม (Sweep) แล้วกลับตัว เกิด CHOCH + BOS แล้วรอย่อกลับมาที่โซนเพื่อเข้า' },
  '30min': { model: 'trend',   style: 'เดย์เทรด ตามเทรนด์',       hold: 'ถือ 2–12 ชม.',
             how: 'เทรนด์ใหญ่ชัด + H1 เห็นด้วย → รอราคาย่อมาที่โซนแล้วเกิดแท่งกลับตัว (rejection) ค่อยเข้า' },
  '1h':    { model: 'smart',   style: 'ดูทิศทางเท่านั้น',          hold: '—',
             how: 'กรอบนี้ backtest ทุกแบบยังไม่พบ edge — ใช้ดูทิศทางและแนวรับ/ต้านประกอบ ไม่แนะนำให้เข้าจากกรอบนี้' },
  '4h':    { model: 'trend',   style: 'สวิงเทรด ตามเทรนด์',       hold: 'ถือ 1–5 วัน',
             how: 'กรอบที่หลักฐานดีที่สุด: เทรนด์ D1 ชัด → รอราคาย่อมาที่โซนแล้วเกิดแท่งกลับตัว + MACD หันทาง ค่อยเข้า' },
  '1day':  { model: 'context', style: 'ภาพใหญ่ (ไม่เข้าเทรด)',     hold: '—',
             how: 'ใช้บอกว่าตลาดใหญ่ขึ้นหรือลง เพื่อเลือกฝั่งเทรดในกรอบเล็ก' },
};

const EVIDENCE_TREND = {
  '4h':    { level: 'good', note: 'H4 ตามเทรนด์: ชนะ 65% · +0.62R/ไม้ · PF 2.9 (backtest walk-forward คิดสเปรดแล้ว)' },
  '30min': { level: 'weak', note: 'M30 ตามเทรนด์ + H1 ยืนยัน: ชนะ 55% · +0.32R/ไม้ · PF 1.8 — ข้อมูลแค่ ~3.5 เดือน ยังบาง' },
};

function dirWord(d) {
  return d === 'UP' ? 'ขาขึ้น' : d === 'DOWN' ? 'ขาลง' : d === 'RANGE' ? 'ไซด์เวย์' : 'ไม่ชัด';
}
function sideFromDir(d) { return d === 'UP' ? 'BUY' : d === 'DOWN' ? 'SELL' : null; }

// Fractal pivots (2 bars each side) in the recent entry-TF candles.
function pivots(candles) {
  const hi = [], lo = [];
  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    if ([-2, -1, 1, 2].every(k => candles[i + k].high <= c.high)) hi.push(c.high);
    if ([-2, -1, 1, 2].every(k => candles[i + k].low >= c.low)) lo.push(c.low);
  }
  return { hi, lo };
}

/**
 * Nearest support / resistance levels from every source the analysis has,
 * merged when they sit within ~0.4 ATR of each other.
 */
function levelsFor(a) {
  const price = a.price;
  const atr = a.indicators.atr || price * 0.002;
  const ind = a.indicators;
  const vp = ind.volumeProfile || {};
  const lq = a.lqSniper || {};
  const raw = [];
  const add = (v, name, w = 1) => { if (v != null && isFinite(v)) raw.push({ price: v, name, w }); };

  add(ind.support, 'Swing Low', 2);
  add(ind.resistance, 'Swing High', 2);
  if (ind.srZone) add(ind.srZone.mid, ind.srZone.htf ? 'โซน S/R กรอบใหญ่' : `โซน S/R (${ind.srZone.touches} ครั้ง)`, 3);
  if (ind.priorDay) { add(ind.priorDay.high, 'High เมื่อวาน', 2); add(ind.priorDay.low, 'Low เมื่อวาน', 2); }
  add(vp.poc, 'POC (วอลุ่มหนาสุด)', 2);
  add(vp.vah, 'VAH', 1);
  add(vp.val, 'VAL', 1);
  add(ind.ema200, 'EMA200', 2);
  if (lq.liquidity) {
    if (lq.liquidity.bsl) add(lq.liquidity.bsl.level, 'Buy-side liquidity', 2);
    if (lq.liquidity.ssl) add(lq.liquidity.ssl.level, 'Sell-side liquidity', 2);
  }
  const pv = pivots(a.recentCandles || []);
  pv.hi.forEach(v => add(v, 'จุดกลับตัวล่าสุด', 1));
  pv.lo.forEach(v => add(v, 'จุดกลับตัวล่าสุด', 1));

  // Merge near-duplicates, keep the most meaningful name.
  raw.sort((x, y) => x.price - y.price);
  const merged = [];
  for (const l of raw) {
    const m = merged[merged.length - 1];
    if (m && Math.abs(l.price - m.sum / m.wt) <= atr * 0.4) {
      m.sum += l.price * l.w; m.wt += l.w; m.hits++;
      if (l.w > m.bestW) { m.name = l.name; m.bestW = l.w; }
    } else {
      merged.push({ sum: l.price * l.w, wt: l.w, hits: 1, name: l.name, bestW: l.w });
    }
  }
  const out = merged.map(m => ({ price: r2(m.sum / m.wt), name: m.name, strength: Math.min(3, m.hits) }));
  const gap = atr * 0.2;
  const supportAll = out.filter(l => l.price < price - gap).sort((x, y) => y.price - x.price);
  const resistanceAll = out.filter(l => l.price > price + gap).sort((x, y) => x.price - y.price);
  return { support: supportAll.slice(0, 3), resistance: resistanceAll.slice(0, 3), supportAll, resistanceAll };
}

// Walk-forward result of the zone + reversal-candle confirmation itself
// (scripts/confirm-check.js, XAU, spread 0.3, SL vs TP1, 2026-12-18 run on
// the .cache history). Roughly break-even everywhere; H4's first half was
// positive but the second half was not. Requiring ★ zones did not help.
const CONFIRM_EVIDENCE = {
  '4h':    { level: 'none', note: 'H4: 380 ไม้ · ชนะ 44% · +0.10R/ไม้ — ครึ่งแรก +0.23R แต่ครึ่งหลัง −0.04R ยังไม่นิ่ง' },
  '1h':    { level: 'none', note: 'H1: 639 ไม้ · ชนะ 40% · −0.03R/ไม้ ≈ เสมอตัว' },
  '30min': { level: 'none', note: 'M30: 754 ไม้ · ชนะ 42% · +0.04R/ไม้ ≈ เสมอตัว' },
  '15min': { level: 'none', note: 'M15: 1,394 ไม้ · ชนะ 41% · −0.01R/ไม้ ≈ เสมอตัว' },
  '5min':  { level: 'none', note: 'M5: 1,134 ไม้ · ชนะ 41% · −0.03R/ไม้ ≈ เสมอตัว' },
};

const PATTERN_TH = { pin: 'แท่งไส้ยาว (Pin bar)', engulf: 'แท่งกลืนกิน (Engulfing)' };

/** Reversal candle in the trade's direction: pin bar or engulfing. */
function reversalBar(c, prev, buy) {
  const range = c.high - c.low;
  if (!(range > 0)) return null;
  const top = Math.max(c.open, c.close), bot = Math.min(c.open, c.close);
  if (buy) {
    if (bot - c.low >= range * 0.45 && c.close - c.low >= range * 0.6) return 'pin';
    if (prev && c.close > c.open && prev.close < prev.open && c.close >= prev.open && c.open <= prev.close) return 'engulf';
  } else {
    if (c.high - top >= range * 0.45 && c.high - c.close >= range * 0.6) return 'pin';
    if (prev && c.close < c.open && prev.close > prev.open && c.close <= prev.open && c.open >= prev.close) return 'engulf';
  }
  return null;
}

/**
 * The suggested trade for a TF, in three states:
 *  - 'signal'    a model's own trigger fired → its entry/SL/TP as-is.
 *  - 'confirmed' price reached a level on the trend side AND a CLOSED candle
 *                reversed there (pin bar / engulfing, closing back across the
 *                level) → entry = that close, SL beyond the candle's extreme
 *                (+0.2 ATR), TP1/TP2 at opposite levels 1R–4R away.
 *  - 'watch'     only the zone to watch — no entry, SL or TP until a reversal
 *                candle confirms (the user asked not to be given prices before).
 * Only closed candles count (Twelve Data's last bar is still forming). A
 * confirmation is dropped once price hits its SL or runs >0.5R past entry.
 * Backtested with scripts/confirm-check.js: ≈ break-even (CONFIRM_EVIDENCE).
 */
function suggest({ side, trade, waitAt, price, atr, lv, candles = [] }) {
  if (!side || !isFinite(price)) return null;
  const buy = side === 'BUY';
  if (trade && trade.entry != null && trade.sl != null) {
    const risk = Math.abs(trade.entry - trade.sl);
    return {
      kind: 'signal', side, order: buy ? 'Buy' : 'Sell',
      entry: trade.entry, sl: trade.sl, tp1: trade.tp1, tp2: trade.tp2 != null ? trade.tp2 : null,
      rr1: risk > 0 && trade.tp1 != null ? r2(Math.abs(trade.tp1 - trade.entry) / risk) : null,
      entryWhy: 'สัญญาณของโมเดลครบเงื่อนไข', slWhy: 'จากโมเดล', tpWhy: 'จากโมเดล',
    };
  }
  // Floor ATR at 0.05% of price: flat weekend bars otherwise give a near-zero ATR.
  const a = Math.max(isFinite(atr) && atr > 0 ? atr : 0, price * 0.0005);
  const same = buy ? lv.supportAll : lv.resistanceAll;       // where a reversal should happen
  const opp = buy ? lv.resistanceAll : lv.supportAll;        // where we take profit

  // ---- confirmed: reversal candle at a level, in the last two CLOSED bars ----
  const zoneLevels = same.map(l => ({ price: l.price, name: l.name }));
  if (waitAt && waitAt.price != null && (buy ? waitAt.price < price : waitAt.price > price)) {
    zoneLevels.push({ price: waitAt.price, name: waitAt.label });
  }
  const n = candles.length;
  for (const k of [2, 3]) {
    const i = n - k;
    if (i < 1) break;
    const c = candles[i], prev = candles[i - 1];
    const pat = reversalBar(c, prev, buy);
    if (!pat) continue;
    const extreme = buy ? Math.min(c.low, pat === 'engulf' ? prev.low : Infinity)
                        : Math.max(c.high, pat === 'engulf' ? prev.high : -Infinity);
    // The candle must have reached the level and closed back on our side of it.
    const level = zoneLevels
      .filter(L => (buy ? extreme <= L.price + a * 0.15 && c.close > L.price : extreme >= L.price - a * 0.15 && c.close < L.price))
      .sort((x, y) => Math.abs(x.price - c.close) - Math.abs(y.price - c.close))[0];
    if (!level) continue;
    const entry = c.close;
    let sl = buy ? extreme - a * 0.2 : extreme + a * 0.2;
    let slDist = Math.abs(entry - sl);
    if (slDist < a * 0.5) { slDist = a * 0.5; sl = buy ? entry - slDist : entry + slDist; }
    if (slDist > a * 3) continue;                              // stop too wide to be worth it
    const after = candles.slice(i + 1);
    if (after.some(b => (buy ? b.low <= sl : b.high >= sl))) continue;          // already stopped out
    if (buy ? price - entry > slDist * 0.5 : entry - price > slDist * 0.5) continue; // ran away — missed
    const targets = opp.filter(l => {
      const d = Math.abs(l.price - entry);
      return d >= slDist && d <= slDist * 4 && (buy ? l.price > entry : l.price < entry);
    });
    const tp1 = targets[0] ? targets[0].price : (buy ? entry + slDist * 1.5 : entry - slDist * 1.5);
    const tp2Dist = Math.max(Math.abs(tp1 - entry) + slDist, slDist * 2.5);
    const tp2 = targets[1] ? targets[1].price : (buy ? entry + tp2Dist : entry - tp2Dist);
    return {
      kind: 'confirmed', side, order: buy ? 'Buy' : 'Sell',
      entry: r2(entry), sl: r2(sl), tp1: r2(tp1), tp2: r2(tp2),
      rr1: r2(Math.abs(tp1 - entry) / slDist),
      pattern: pat, patternTh: PATTERN_TH[pat], candleTime: c.time, barsAgo: k - 1,
      zone: r2(level.price),
      entryWhy: `${PATTERN_TH[pat]} ปิดกลับตัวที่ ${level.name} ${level.price.toFixed(2)} — เข้าที่ราคาปิดแท่ง`,
      slWhy: `เลย${buy ? 'ไส้ล่าง' : 'ไส้บน'}ของแท่งกลับตัว + 0.2 ATR`,
      tpWhy: targets[0] ? `${buy ? 'แนวต้าน' : 'แนวรับ'}ฝั่งตรงข้าม (${targets[0].name})` : 'RR 1:1.5 (ไม่มีแนวที่ไกลพอ)',
    };
  }

  // ---- watch: just the zone ----
  let zone = null, zoneWhy = null;
  if (waitAt && waitAt.price != null && (buy ? waitAt.price < price : waitAt.price > price)
      && Math.abs(waitAt.price - price) <= a * 4) {
    zone = waitAt.price; zoneWhy = waitAt.label;
  } else if (same.length) {
    zone = same[0].price; zoneWhy = (buy ? 'แนวรับ S1 · ' : 'แนวต้าน R1 · ') + same[0].name;
  } else {
    return null;
  }
  return {
    kind: 'watch', side, zone: r2(zone), zoneWhy,
    distance: r2(zone - price), atZone: Math.abs(zone - price) <= a * 0.15,
  };
}

/** Turn one analysis payload into a plain-language plan for its TF. */
function buildTfPlan(a) {
  const tf = a.interval;
  const meta = TF_MODEL[tf] || TF_MODEL['1h'];
  const trendDir = a.indicators.trendTF ? a.indicators.trendTF.direction : null;
  const structDir = a.indicators.structureTF ? a.indicators.structureTF.direction : null;
  const bias = sideFromDir(trendDir);

  let action = 'WAIT';           // BUY | SELL | WAIT | NONE (context / no-trade TF)
  let side = null;               // the side we're waiting for / in
  let trade = null;              // { entry, sl, tp1, tp2, rr } when a trigger fired
  let waitAt = null;             // { price, label } where to wait for the setup
  let progress = null;           // { have, need, label }
  let todo = [];                 // what is still missing
  let evidence = { level: 'none', note: 'ยังไม่พบ edge จาก backtest' };

  if (meta.model === 'trend') {
    const inst = a.institutional || {};
    const es = inst.entrySignal || {};
    evidence = EVIDENCE_TREND[tf] || evidence;
    side = inst.side || bias;
    if (es.fire) {
      action = es.side;
      side = es.side;
      trade = { entry: es.entry, sl: es.sl, tp1: es.tp1, tp2: es.tp2, rr: es.rr1 };
    }
    if (inst.entryPlan && inst.entryPlan.price != null) {
      waitAt = { price: inst.entryPlan.price, label: inst.entryPlan.basis || 'โซนเข้า' };
    }
    const ck = inst.checklist || [];
    progress = { have: ck.filter(c => c.got).length, need: ck.length || 7, label: 'เงื่อนไขโซน' };
    todo = (es.blockers && es.blockers.length ? es.blockers : ck.filter(c => !c.got).map(c => c.name)).slice(0, 3);
  } else if (meta.model === 'lq') {
    const lq = a.lqSniper || {};
    evidence = lq.evidence || evidence;
    side = lq.side || bias;
    if (lq.signal === 'BUY' || lq.signal === 'SELL') {
      action = lq.signal;
      if (lq.plan) trade = { entry: lq.plan.entry, sl: lq.plan.sl, tp1: lq.plan.tp1, tp2: lq.plan.tp2, rr: lq.plan.rr1 };
    } else if (lq.plan) {
      waitAt = { price: lq.plan.entry, label: 'โซนรอเข้า (หลัง Sweep)' };
    } else if (lq.liquidity) {
      const pool = side === 'BUY' ? lq.liquidity.ssl : side === 'SELL' ? lq.liquidity.bsl : null;
      if (pool) waitAt = { price: pool.level, label: side === 'BUY' ? 'รอราคากวาด Low นี้แล้วดีดกลับ' : 'รอราคากวาด High นี้แล้วตบกลับ' };
    }
    progress = { have: lq.score || 0, need: 100, label: 'คะแนน LQ', pct: true };
    todo = (lq.blockers || []).slice(0, 3);
  } else if (meta.model === 'fade') {
    const f = a.ma200Fade || {};
    evidence = f.evidence || evidence;
    side = f.side || null;
    if (f.signal === 'BUY' || f.signal === 'SELL') {
      action = f.signal;
      if (f.plan) trade = { entry: f.plan.entry, sl: f.plan.sl, tp1: f.plan.tp1, tp2: f.plan.tp2, rr: f.plan.rr1 };
    } else if (f.ma200 != null) {
      waitAt = { price: f.ma200, label: 'EMA200 — รอราคามาแตะแล้วยืนได้' };
    }
    const ck = f.checklist || [];
    if (ck.length) progress = { have: ck.filter(c => c.got || c.ok).length, need: ck.length, label: 'เงื่อนไข' };
    todo = (f.blockers || []).slice(0, 3);
  } else if (meta.model === 'smart') {
    const s = a.signal;
    side = s.direction || bias;
    action = 'NONE';
    progress = { have: s.score, need: 9, label: 'Setup Score' };
    if (s.waitReason) todo = [s.waitReason];
  } else {
    action = 'NONE';
    side = bias;
  }

  // One-line headline a beginner can act on.
  let headline;
  if (action === 'BUY' || action === 'SELL') {
    headline = `${action === 'BUY' ? 'ซื้อ' : 'ขาย'}ได้ตอนนี้ — สัญญาณครบ`;
  } else if (meta.model === 'context') {
    headline = `ภาพใหญ่${dirWord(trendDir === 'NEUTRAL' ? structDir : (structDir || trendDir))}`;
  } else if (meta.model === 'smart') {
    headline = side ? `ทิศทางเอียง${side === 'BUY' ? 'ขึ้น' : 'ลง'} — ดูอย่างเดียว` : 'ทิศทางยังไม่ชัด';
  } else if (side) {
    headline = `รอจังหวะ${side === 'BUY' ? 'ซื้อ' : 'ขาย'}` + (waitAt ? ` แถว ${waitAt.price.toFixed(2)}` : '');
  } else {
    headline = 'ยังไม่มีทิศทาง — อยู่เฉยๆ';
  }

  const lv = levelsFor(a);
  // Side for the suggestion: the model's side, else the bigger-TF trend, else structure.
  const planSide = (action === 'BUY' || action === 'SELL') ? action
    : side || sideFromDir(trendDir) || sideFromDir(structDir);
  const suggestion = meta.model === 'context' ? null
    : suggest({ side: planSide, trade, waitAt, price: a.price, atr: a.indicators.atr, lv, candles: a.recentCandles || [] });
  // Keep the headline's price in step with the suggested entry.
  if (suggestion && suggestion.kind !== 'signal') suggestion.evidence = CONFIRM_EVIDENCE[tf] || { level: 'none', note: 'ยังไม่ได้ทดสอบกรอบนี้' };
  // Every evidence table above was measured on gold only: never show those
  // numbers as proof for another asset.
  if (a.assetKey && a.assetKey !== 'XAU') {
    const untested = { level: 'none', note: `ยังไม่ได้ backtest กับ ${a.assetKey} — ตัวเลขผลทดสอบทั้งหมดมาจากทองคำ ใช้กับสินทรัพย์นี้ไม่ได้` };
    evidence = untested;
    if (suggestion) suggestion.evidence = untested;
  }
  if (suggestion) {
    const th = suggestion.side === 'BUY' ? 'ซื้อ' : 'ขาย';
    if (suggestion.kind === 'confirmed') {
      headline = `เกิดแท่งกลับตัวแล้ว — ${th}ได้ที่ ${suggestion.entry.toFixed(2)}`;
    } else if (suggestion.kind === 'watch') {
      headline = suggestion.atZone
        ? `ราคาถึงโซน${th} ${suggestion.zone.toFixed(2)} แล้ว — รอแท่งกลับตัวปิด`
        : `เฝ้าโซน${th} ${suggestion.zone.toFixed(2)} — รอราคาไปถึงแล้วเกิดแท่งกลับตัว`;
    }
  }

  return {
    interval: tf,
    label: TF_LABEL[tf] || tf,
    style: meta.style,
    hold: meta.hold,
    how: meta.how,
    model: meta.model,
    price: r2(a.price),
    atr: r2(a.indicators.atr),
    trend: { tf: a.trendInterval, dir: trendDir, word: dirWord(trendDir) },
    structure: { tf: a.higherInterval, dir: structDir, word: dirWord(structDir) },
    rsi: a.indicators.rsi != null ? Math.round(a.indicators.rsi) : null,
    action, side, headline,
    trade, waitAt, progress, todo,
    evidence,
    levels: { support: lv.support, resistance: lv.resistance },
    suggestion,
    candleTime: a.candleTime,
    dataAt: a.generatedAt,            // when this TF's prices were fetched (cache time)
    stale: !!a.stale,
  };
}

module.exports = { buildTfPlan, suggest, reversalBar, TF_MODEL, TF_LABEL };
