'use strict';

// Email alert for the plan page's "เข้าได้" card: a timeframe whose suggestion
// is a confirmed reversal candle at a zone (or a fired model signal). Pure
// helpers only — server.js does the polling and sending.
//
// Several timeframes often confirm the same trade (e.g. M30 and H1 both
// "sell at 3595.07"): those are grouped by side + entry and mailed once.

const TF_SHORT = { '5min': 'M5', '15min': 'M15', '30min': 'M30', '1h': 'H1', '4h': 'H4', '1day': 'D1' };
// Contract size per 1.00 lot, same as app.html.
const CONTRACT = { XAU: 100, BTC: 1 };

/** The suggestion to alert on, or null when the TF is only watching/waiting. */
function entryOf(plan) {
  if (!plan || plan.ok === false || plan.stale) return null;
  const s = plan.suggestion;
  if (!s || (s.kind !== 'confirmed' && s.kind !== 'signal')) return null;
  if (s.entry == null || s.sl == null) return null;
  return s;
}

/** One setup on one timeframe: the same candle stays "confirmed" for two bars. */
function alertKey(asset, plan) {
  const s = entryOf(plan);
  if (!s) return null;
  return [asset, plan.interval, s.side, s.candleTime || plan.candleTime || '', s.entry].join('|');
}

/** One trade regardless of timeframe: side + entry price. */
function tradeKey(asset, plan) {
  const s = entryOf(plan);
  if (!s) return null;
  return [asset, 'trade', s.side, Number(s.entry).toFixed(2)].join('|');
}

/** Group plans that confirm the same trade; keeps timeframe order. */
function groupByTrade(asset, plans) {
  const groups = new Map();
  for (const p of plans) {
    const k = tradeKey(asset, p);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  return [...groups.entries()].map(([key, list]) => ({ key, plans: list }));
}

function money(v) {
  return (v >= 0 ? '+$' : '−$') + Math.abs(v).toFixed(2);
}

/** { subject, text } for one trade, confirmed on one or more timeframes. */
function formatAlert({ asset, assetLabel, plan, plans, lot = 0.01, url }) {
  const list = plans || [plan];
  const first = list[0];
  const s0 = entryOf(first);
  const tfs = list.map(p => TF_SHORT[p.interval] || p.interval);
  const th = s0.side === 'BUY' ? 'ซื้อ' : 'ขาย';
  const size = (CONTRACT[asset] || 1) * lot;
  const f = v => Number(v).toFixed(2);
  const pnl = (s, p) => money((s.side === 'BUY' ? p - s.entry : s.entry - p) * size);

  const subject = `[Gold] เข้าได้: ${th} ${assetLabel} ${tfs.join('+')} @ ${f(s0.entry)} · SL ${f(s0.sl)} · TP1 ${f(s0.tp1)}`;

  const blocks = list.map((p, i) => {
    const s = entryOf(p);
    return [
      `[${tfs[i]}] ${p.style || ''}`.trim(),
      s.kind === 'confirmed'
        ? `  ${s.patternTh} ปิดกลับตัวที่โซน ${f(s.zone)} (แท่ง ${s.candleTime} UTC)`
        : '  สัญญาณของโมเดลครบเงื่อนไข',
      `  SL  ${f(s.sl)}   (${pnl(s, s.sl)} ที่ ${lot} lot)`,
      `  TP1 ${f(s.tp1)}   (${pnl(s, s.tp1)})`,
      s.tp2 != null ? `  TP2 ${f(s.tp2)}   (${pnl(s, s.tp2)})` : '',
      s.rr1 != null ? `  R:R 1:${s.rr1}` : '',
      s.evidence && s.evidence.note ? `  backtest: ${s.evidence.note}` : '',
    ].filter(Boolean).join('\n');
  });

  const text = [
    `เข้าได้: ${th} (${s0.order}) ที่ ${f(s0.entry)} — ยืนยันบน ${tfs.join(', ')}`,
    `ราคาตอนตรวจ: ${f(first.price)} · เทรนด์ ${first.trend && first.trend.word ? first.trend.word : '-'}`,
    '',
    blocks.join('\n\n'),
    '',
    list.length > 1 ? 'SL/TP ต่างกันเล็กน้อยตามกรอบ — เลือกใช้ชุดของกรอบที่คุณเทรด' : '',
    s0.slWhy ? `SL: ${s0.slWhy}` : '',
    s0.tpWhy ? `TP: ${s0.tpWhy}` : '',
    'ราคาอาจวิ่งไปแล้ว — เช็คราคาจริงก่อนเข้า ถ้าวิ่งเกินครึ่งทางของ SL ให้ข้าม',
    url ? `ดูแผน: ${url}` : '',
    '',
    'อีเมลอัตโนมัติ — ไม่ใช่คำแนะนำการลงทุน · ยังไม่รวมสเปรดและค่าคอม',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { subject, text };
}

module.exports = { entryOf, alertKey, tradeKey, groupByTrade, formatAlert, TF_SHORT };
