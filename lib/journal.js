'use strict';

// Signal journal: every "เข้าได้" the plan page shows (a confirmed reversal
// candle or a fired model signal) is recorded once, then followed on later
// candles until price reaches TP1 (win) or SL (loss) first. Pure helpers only:
// server.js loads/saves the file and feeds candles.
//
// Rules, kept simple and conservative:
//  - Entry is the signal candle's close, from the moment that candle closed.
//  - A candle that touches both SL and TP1 counts as a loss (order unknown).
//  - After TP1 the trade keeps being followed to see whether TP2 is reached
//    before SL (tp2: true/false); the result stays a win either way.
//  - Still open after MAX_OPEN_MS: closed as 'expired' at the last close.

const { entryOf } = require('./entryAlert');

const TF_MS = { '5min': 3e5, '15min': 9e5, '30min': 18e5, '1h': 36e5, '4h': 144e5, '1day': 864e5 };
const MAX_OPEN_MS = 7 * 864e5;
const MERGE_MS = 24 * 36e5;       // same side+entry within a day = the same trade on another TF
const KEEP = 500;

const ms = (t) => Date.parse(String(t).replace(' ', 'T') + (String(t).endsWith('Z') ? '' : 'Z'));
const r2 = (x) => Math.round(x * 100) / 100;

/** When the signal candle closed (ms), i.e. when the trade could be entered. */
function entryTimeOf(plan, s) {
  const open = ms(s.candleTime || plan.candleTime);
  return isFinite(open) ? open + (TF_MS[plan.interval] || 0) : NaN;
}

/**
 * Add the confirmed setups of `plans` to `journal` (array, newest last).
 * Returns the records that were added or got a new timeframe.
 */
function recordSignals(journal, asset, plans, now = Date.now()) {
  const changed = [];
  for (const plan of plans) {
    const s = entryOf(plan);
    if (!s || s.tp1 == null) continue;
    const entryAt = entryTimeOf(plan, s);
    if (!isFinite(entryAt)) continue;
    const entry = Number(s.entry);
    const same = journal.find(j => j.asset === asset && j.side === s.side && j.entry === entry
      && Math.abs(j.entryAt - entryAt) <= MERGE_MS);
    if (same) {
      if (!same.tfs.includes(plan.interval)) { same.tfs.push(plan.interval); changed.push(same); }
      continue;
    }
    const rec = {
      id: `${asset}-${s.side}-${entry}-${entryAt}`,
      asset, side: s.side, tfs: [plan.interval], kind: s.kind, pattern: s.patternTh || null,
      entry, sl: Number(s.sl), tp1: Number(s.tp1), tp2: s.tp2 != null ? Number(s.tp2) : null,
      rr1: s.rr1 != null ? s.rr1 : r2(Math.abs(s.tp1 - entry) / Math.abs(entry - s.sl)),
      entryAt, seenAt: now, status: 'open', tp2Hit: null, exit: null, exitAt: null, r: null,
      checkedFrom: entryAt,
    };
    journal.push(rec);
    changed.push(rec);
  }
  if (journal.length > KEEP) journal.splice(0, journal.length - KEEP);
  return changed;
}

/**
 * Follow one record on `candles` (chronological, {time, high, low, close}).
 * Candles whose open time is before the record's checkedFrom are skipped; the
 * last candle is re-read next time because it may still be forming.
 * Returns true when the record changed.
 */
function resolve(rec, candles, now = Date.now()) {
  if (rec.status !== 'open' && rec.tp2Hit !== null) return false;
  if (rec.status === 'loss' || rec.status === 'expired') return false;
  const buy = rec.side === 'BUY';
  const risk = Math.abs(rec.entry - rec.sl);
  let changed = false, last = null;
  for (const c of candles) {
    const t = ms(c.time);
    if (!(t >= rec.checkedFrom)) continue;
    last = c;
    const hitSL = buy ? c.low <= rec.sl : c.high >= rec.sl;
    if (rec.status === 'open') {
      const hitTP = buy ? c.high >= rec.tp1 : c.low <= rec.tp1;
      if (hitSL) {                                 // includes "both in one candle"
        Object.assign(rec, { status: 'loss', exit: rec.sl, exitAt: t, r: -1, tp2Hit: false });
        return true;
      }
      if (hitTP) {
        Object.assign(rec, { status: 'win', exit: rec.tp1, exitAt: t, r: r2(Math.abs(rec.tp1 - rec.entry) / risk) });
        changed = true;
        if (rec.tp2 == null) { rec.tp2Hit = false; return true; }
        // The same candle may also reach TP2; check it below.
      }
    }
    if (rec.status === 'win' && rec.tp2Hit === null) {
      const hitTP2 = buy ? c.high >= rec.tp2 : c.low <= rec.tp2;
      if (hitSL && t > rec.exitAt) { rec.tp2Hit = false; return true; }
      if (hitTP2) { rec.tp2Hit = true; return true; }
    }
  }
  if (last) rec.checkedFrom = ms(last.time);
  if (rec.status === 'open' && now - rec.entryAt > MAX_OPEN_MS && last) {
    const move = buy ? last.close - rec.entry : rec.entry - last.close;
    Object.assign(rec, { status: 'expired', exit: r2(last.close), exitAt: ms(last.time), r: r2(move / risk), tp2Hit: false });
    return true;
  }
  if (rec.status === 'win' && rec.tp2Hit === null && now - rec.entryAt > MAX_OPEN_MS) { rec.tp2Hit = false; return true; }
  return changed;
}

/** Totals for the page: per asset, plus per timeframe. */
function summarize(journal, asset) {
  const list = journal.filter(j => !asset || j.asset === asset);
  const done = list.filter(j => j.status === 'win' || j.status === 'loss');
  const wins = done.filter(j => j.status === 'win').length;
  const sumR = r2(list.filter(j => j.r != null).reduce((a, j) => a + j.r, 0));
  const avgRR = done.length ? done.reduce((a, j) => a + j.rr1, 0) / done.length : null;
  const byTf = {};
  for (const j of done) {
    for (const tf of j.tfs) {
      const b = byTf[tf] || (byTf[tf] = { n: 0, wins: 0, sumR: 0 });
      b.n++; if (j.status === 'win') b.wins++; b.sumR = r2(b.sumR + j.r);
    }
  }
  return {
    total: list.length, open: list.filter(j => j.status === 'open').length,
    closed: done.length, wins, losses: done.length - wins,
    expired: list.filter(j => j.status === 'expired').length,
    winRate: done.length ? wins / done.length : null,
    // Win rate needed to break even at the average TP1 distance.
    breakEven: avgRR ? 1 / (1 + avgRR) : null,
    sumR, byTf,
  };
}

module.exports = { recordSignals, resolve, summarize, entryTimeOf, TF_MS, MAX_OPEN_MS };
