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
  const support = out.filter(l => l.price < price - gap).sort((x, y) => y.price - x.price).slice(0, 3);
  const resistance = out.filter(l => l.price > price + gap).sort((x, y) => x.price - y.price).slice(0, 3);
  return { support, resistance };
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
    levels: levelsFor(a),
    candleTime: a.candleTime,
    stale: !!a.stale,
  };
}

module.exports = { buildTfPlan, TF_MODEL, TF_LABEL };
