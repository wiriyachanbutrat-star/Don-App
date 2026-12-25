/* DiceStats core — pure functions, usable in the browser (window.DiceCore) and in node (require).
 * Reads dice from an image region, keeps statistics, tests fairness and back-tests betting systems.
 * It never predicts the next roll: with fair dice every roll is independent. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DiceCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- image reading ----------

  function isFacePx(r, g, b, th) {
    const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    return mn >= th && mx - mn <= 40;
  }
  function isPipPx(r, g, b) {
    if (Math.max(r, g, b) < 120) return true;            // black pip
    return r > 130 && r - g > 70 && r - b > 70;          // red pip
  }

  // 4-connected components of mask inside box [x0,x1) x [y0,y1).
  function components(mask, w, x0, y0, x1, y1, seen, stamp) {
    const out = [];
    const stack = [];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        if (!mask[i] || seen[i] === stamp) continue;
        seen[i] = stamp;
        stack.push(i);
        let area = 0, minx = x, maxx = x, miny = y, maxy = y;
        while (stack.length) {
          const j = stack.pop();
          const jx = j % w, jy = (j - jx) / w;
          area++;
          if (jx < minx) minx = jx; if (jx > maxx) maxx = jx;
          if (jy < miny) miny = jy; if (jy > maxy) maxy = jy;
          if (jx > x0 && mask[j - 1] && seen[j - 1] !== stamp) { seen[j - 1] = stamp; stack.push(j - 1); }
          if (jx < x1 - 1 && mask[j + 1] && seen[j + 1] !== stamp) { seen[j + 1] = stamp; stack.push(j + 1); }
          if (jy > y0 && mask[j - w] && seen[j - w] !== stamp) { seen[j - w] = stamp; stack.push(j - w); }
          if (jy < y1 - 1 && mask[j + w] && seen[j + w] !== stamp) { seen[j + w] = stamp; stack.push(j + w); }
        }
        out.push({
          area, x: minx, y: miny, w: maxx - minx + 1, h: maxy - miny + 1,
          touch: minx === x0 || miny === y0 || maxx === x1 - 1 || maxy === y1 - 1,
        });
      }
    }
    return out;
  }

  function median(a) {
    if (!a.length) return 0;
    const s = a.slice().sort((p, q) => p - q);
    return s[s.length >> 1];
  }

  /** Find dice faces in img {data,width,height} (RGBA). Returns [{x,y,w,h,pips,ok}]. */
  function findDice(img, opts) {
    const th = (opts && opts.whiteTh) || 225;
    const { data, width: w, height: h } = img;
    const face = new Uint8Array(w * h), pip = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const r = data[p], g = data[p + 1], b = data[p + 2];
      if (isFacePx(r, g, b, th)) face[i] = 1;
      else if (isPipPx(r, g, b)) pip[i] = 1;
    }
    const seen = new Int32Array(w * h);
    let stamp = 1;
    let cands = components(face, w, 0, 0, w, h, seen, stamp).filter((c) => {
      if (c.touch || c.w < 10 || c.h < 10) return false;
      const asp = c.w / c.h;
      return asp > 0.7 && asp < 1.43 && c.area / (c.w * c.h) >= 0.45;
    });
    const med = median(cands.map((c) => c.w));
    cands = cands.filter((c) => c.w > med * 0.6 && c.w < med * 1.6);

    return cands.map((c) => {
      const inset = Math.max(1, Math.round(c.w * 0.06));
      const bx0 = c.x + inset, by0 = c.y + inset, bx1 = c.x + c.w - inset, by1 = c.y + c.h - inset;
      const boxArea = c.w * c.h;
      const pips = components(pip, w, bx0, by0, bx1, by1, seen, ++stamp).filter((p) => {
        if (p.touch) return false;
        if (p.area < Math.max(2, boxArea * 0.006) || p.area > boxArea * 0.2) return false;
        const asp = p.w / p.h;
        return asp > 0.4 && asp < 2.5;
      }).length;
      return { x: c.x, y: c.y, w: c.w, h: c.h, pips, ok: pips >= 1 && pips <= 6 };
    });
  }

  /** Group dice into rounds of three. axis 'col': each column is a round (dice top→bottom);
   *  'row': each row is a round. Rounds come out left→right (or top→bottom); reverse flips that. */
  function groupRounds(dice, opts) {
    const axis = (opts && opts.axis) || 'col';
    const reverse = !!(opts && opts.reverse);
    const P = (d) => (axis === 'col' ? d.x + d.w / 2 : d.y + d.h / 2);
    const S = (d) => (axis === 'col' ? d.y + d.h / 2 : d.x + d.w / 2);
    const size = median(dice.map((d) => d.w)) || 1;
    const sorted = dice.slice().sort((a, b) => P(a) - P(b));
    const groups = [];
    for (const d of sorted) {
      const g = groups[groups.length - 1];
      if (g && P(d) - g.p < size * 0.5) { g.items.push(d); g.p = (g.p * (g.items.length - 1) + P(d)) / g.items.length; }
      else groups.push({ p: P(d), items: [d] });
    }
    const rounds = [], bad = [];
    for (const g of groups) {
      g.items.sort((a, b) => S(a) - S(b));
      if (g.items.length === 3 && g.items.every((d) => d.ok)) rounds.push(g.items.map((d) => d.pips));
      else bad.push(g.items);
    }
    if (reverse) rounds.reverse();
    return { rounds, bad };
  }

  /** Read the rounds in an image region. whiteTh 0 = derive it from the image: the dice faces are the
   *  brightest thing in the box, and reading works at about 87% of their whiteness (measured from 100% down
   *  to 70% brightness). The region is read again a little higher; if the two reads differ, it is unsure. */
  function readDice(img, opts) {
    const o = opts || {};
    let th = o.whiteTh, tooDark = false;
    if (!th) {
      const n = img.width * img.height, hist = new Uint32Array(256);
      for (let i = 0, p = 0; i < n; i++, p += 4) hist[Math.min(img.data[p], img.data[p + 1], img.data[p + 2])]++;
      let acc = 0, white = 255;
      for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.05) { white = v; break; } }
      th = Math.max(120, Math.round(white * 0.87));
      tooDark = white < 172; // below ~70% brightness pips start to be misread
    }
    const once = (t) => {
      const dice = findDice(img, { whiteTh: t });
      return { ...groupRounds(dice, o), dice, found: dice.length, th: t };
    };
    const a = once(th), b = once(th + 4);
    const key = (r) => JSON.stringify(r.rounds);
    a.tooDark = tooDark;
    a.unsure = tooDark || !a.rounds.length || key(a) !== key(b) || a.bad.length > 0;
    return a;
  }

  const sameRound = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

  /** Align a freshly read strip with the end of history. Returns {added, overlap}. */
  function mergeOverlap(hist, strip) {
    for (let k = Math.min(hist.length, strip.length); k >= 1; k--) {
      let ok = true;
      for (let i = 0; i < k && ok; i++) ok = sameRound(hist[hist.length - k + i], strip[i]);
      if (ok) return { added: strip.slice(k), overlap: k };
    }
    return { added: strip.slice(), overlap: 0 };
  }

  // ---------- probability ----------

  const sumOf = (r) => r[0] + r[1] + r[2];
  const isTriple = (r) => r[0] === r[1] && r[1] === r[2];
  const sideOf = (r) => (sumOf(r) >= 11 ? 'H' : 'L'); // สูง 11–18, ต่ำ 3–10

  // exact distribution of the sum of three fair dice
  const SUM_P = (() => {
    const p = new Array(19).fill(0);
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) p[a + b + c] += 1 / 216;
    return p;
  })();

  /** Win probability and expected value per 1 unit for a hi/lo bet. */
  function theory(rules) {
    const pWin = rules.tripleKills ? 105 / 216 : 108 / 216;
    const payout = rules.payout;
    return { pWin, ev: pWin * payout - (1 - pWin) };
  }

  // regularized upper incomplete gamma Q(a,x) (Numerical Recipes)
  function lnGamma(z) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let x = z, y = z, t = x + 5.5;
    t -= (x + 0.5) * Math.log(t);
    let s = 1.000000000190015;
    for (const k of c) s += k / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function gammaQ(a, x) {
    if (x <= 0) return 1;
    const gln = lnGamma(a);
    if (x < a + 1) {
      let ap = a, sum = 1 / a, del = sum;
      for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
      return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
    }
    let b = x + 1 - a, c = 1e300, d = 1 / b, hh = d;
    for (let i = 1; i < 500; i++) {
      const an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; const del = d * c; hh *= del;
      if (Math.abs(del - 1) < 1e-12) break;
    }
    return Math.exp(-x + a * Math.log(x) - gln) * hh;
  }
  const chiSquareP = (chi2, df) => gammaQ(df / 2, chi2 / 2);

  // two-sided p-value of a normal z
  function normalP(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804014327 * Math.exp(-z * z / 2);
    const q = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return 2 * q;
  }
  function binomTest(k, n, p) {
    if (!n) return { k, n, rate: 0, expected: p, z: 0, p: 1 };
    const z = (k - n * p) / Math.sqrt(n * p * (1 - p));
    return { k, n, rate: k / n, expected: p, z, p: normalP(z) };
  }

  function stats(hist) {
    const n = hist.length;
    const faces = [0, 0, 0, 0, 0, 0, 0];
    const sums = new Array(19).fill(0);
    let hi = 0, triples = 0;
    let longest = { len: 0, side: null }, cur = 0;
    let sameAfter = 0, pairs = 0;
    hist.forEach((r, i) => {
      r.forEach((f) => faces[f]++);
      sums[sumOf(r)]++;
      if (sideOf(r) === 'H') hi++;
      if (isTriple(r)) triples++;
      if (i && sideOf(r) === sideOf(hist[i - 1])) { cur++; sameAfter++; } else cur = 1;
      if (i) pairs++;
      if (cur > longest.len) longest = { len: cur, side: sideOf(r) };
    });
    const expFace = (3 * n) / 6;
    let chi2 = 0;
    for (let f = 1; f <= 6; f++) chi2 += expFace ? (faces[f] - expFace) ** 2 / expFace : 0;
    return {
      n, faces: faces.slice(1), expFace, sums,
      faceTest: { chi2, df: 5, p: n ? chiSquareP(chi2, 5) : 1 },
      hiTest: binomTest(hi, n, 0.5),
      tripleTest: binomTest(triples, n, 1 / 36),
      // does the side repeat more (or less) often than 50%? — the whole idea behind "ตามเค้า/สวนเค้า"
      repeatTest: binomTest(sameAfter, pairs, 0.5),
      longest,
      // typical longest same-side streak in n fair rounds ≈ log2(n)
      typicalLongest: n ? Math.log2(n) : 0,
    };
  }

  /** Expected value of a 1-unit bet on one face, paid 1:1, 2:1 or 3:1 for one, two or three matches.
   *  q = chance of that face on a single die. Fair dice: -17/216 = -7.87 %. */
  const faceEv = (q) => 3 * q - (1 - q) ** 3;

  /** Name a face only when the history proves it is worth betting: enough rounds, far above 1/6
   *  after correcting for testing six faces, and profitable in both halves separately. */
  const FACE_MIN_ROUNDS = 10;
  // exact P(X >= k) for X ~ Binomial(n, p); the normal approximation is too loose for so few rounds
  function binomUpper(k, n, p) {
    if (k <= 0) return 1;
    if (k > n) return 0;
    let term = Math.exp(lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log(1 - p));
    let s = 0;
    for (let i = k; i <= n; i++) {
      s += term;
      term *= ((n - i) / (i + 1)) * (p / (1 - p));
      if (i > n * p && term < s * 1e-14) break;
    }
    return Math.min(1, s);
  }
  function faceSignal(hist) {
    const n = hist.length, half = n >> 1;
    const count = (rs, f) => rs.reduce((a, r) => a + r.filter((x) => x === f).length, 0);
    const faces = [1, 2, 3, 4, 5, 6].map((f) => {
      const k1 = count(hist.slice(0, half), f), k2 = count(hist.slice(half), f);
      const t = binomTest(k1 + k2, 3 * n, 1 / 6);
      const p = Math.min(1, 2 * 6 * binomUpper(k1 + k2, 3 * n, 1 / 6));
      const bothHalves = half > 0 && faceEv(k1 / (3 * half)) > 0 && faceEv(k2 / (3 * (n - half))) > 0;
      return { face: f, count: k1 + k2, rate: t.rate, p, ev: faceEv(t.rate),
        proven: n >= FACE_MIN_ROUNDS && t.z > 0 && p < 0.01 && bothHalves };
    });
    const proven = faces.filter((x) => x.proven).sort((a, b) => b.ev - a.ev);
    return { n, minRounds: FACE_MIN_ROUNDS, faces, pick: proven[0] || null };
  }

  // ---------- betting back-test ----------

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rollDie = (rng) => 1 + Math.floor(rng() * 6);
  const randomRounds = (n, rng) => Array.from({ length: n }, () => [rollDie(rng), rollDie(rng), rollDie(rng)]);

  const STRATEGIES = {
    hi: { name: 'แทงสูงทุกตา', pick: () => 'H' },
    lo: { name: 'แทงต่ำทุกตา', pick: () => 'L' },
    follow: { name: 'ตามเค้า (แทงเหมือนตาที่แล้ว)', pick: (h) => (h.length ? sideOf(h[h.length - 1]) : null) },
    against: { name: 'สวนเค้า (แทงตรงข้ามตาที่แล้ว)', pick: (h) => (h.length ? (sideOf(h[h.length - 1]) === 'H' ? 'L' : 'H') : null) },
    fade3: {
      name: 'สวนเมื่อออกซ้ำ 3 ตา',
      pick: (h) => {
        if (h.length < 3) return null;
        const s = sideOf(h[h.length - 1]);
        return sideOf(h[h.length - 2]) === s && sideOf(h[h.length - 3]) === s ? (s === 'H' ? 'L' : 'H') : null;
      },
    },
    random: { name: 'สุ่มเลือกข้าง', pick: (h, rng) => (rng() < 0.5 ? 'H' : 'L') },
  };

  /** opts: {strategy, money:'flat'|'martingale', unit, maxSteps, payout, tripleKills, seed, from, to}
   *  Bets on rounds [from, to); each decision sees only the rounds before it. */
  function backtest(hist, opts) {
    const strat = STRATEGIES[opts.strategy];
    const rng = mulberry32(opts.seed || 1);
    let bal = 0, peak = 0, maxDD = 0, bets = 0, wins = 0, staked = 0, losses = 0, maxStake = 0;
    const curve = [0];
    const from = opts.from || 0, to = opts.to === undefined ? hist.length : opts.to;
    for (let i = from; i < to; i++) {
      const side = strat.pick(hist.slice(Math.max(0, i - 3), i), rng);
      if (!side) { curve.push(bal); continue; }
      const stake = opts.money === 'martingale' ? opts.unit * 2 ** losses : opts.unit;
      const r = hist[i];
      const win = sideOf(r) === side && !(opts.tripleKills && isTriple(r));
      bets++; staked += stake; if (stake > maxStake) maxStake = stake;
      if (win) { wins++; bal += stake * opts.payout; losses = 0; }
      else { bal -= stake; losses = losses + 1 >= opts.maxSteps ? 0 : losses + 1; }
      if (bal > peak) peak = bal;
      if (peak - bal > maxDD) maxDD = peak - bal;
      curve.push(bal);
    }
    return { bets, wins, winRate: bets ? wins / bets : 0, pnl: bal, staked, roi: staked ? bal / staked : 0, maxDD, maxStake, curve };
  }

  /** The side a strategy's rule bets on the round after `hist` ('H', 'L' or null = no bet).
   *  Uses the same random sequence as backtest, so it matches what the table will score next. */
  function nextBet(hist, strategy, seed) {
    const rng = mulberry32(seed || 1);
    if (strategy === 'random') for (let i = 0; i < hist.length; i++) rng();
    return STRATEGIES[strategy].pick(hist.slice(-3), rng);
  }

  /** The three faces seen most often in past rounds that landed on `side`; [] if there were none. */
  function topFacesForSide(hist, side) {
    const c = [0, 0, 0, 0, 0, 0, 0];
    hist.filter((r) => sideOf(r) === side).forEach((r) => r.forEach((f) => c[f]++));
    return [1, 2, 3, 4, 5, 6].filter((f) => c[f]).sort((a, b) => c[b] - c[a] || a - b).slice(0, 3);
  }

  // ---------- sound test ----------

  const SOUND_MIN_ROUNDS = 10;
  // z-score scaler fitted on past sounds, so loud bands do not dominate distances
  function soundScaler(pairs) {
    const n = pairs.length, d = pairs[0].f.length;
    const mean = Array(d).fill(0), sd = Array(d).fill(0);
    pairs.forEach((x) => x.f.forEach((v, j) => (mean[j] += v / n)));
    pairs.forEach((x) => x.f.forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / n)));
    return { mean, scale: (f) => f.map((v, j) => (sd[j] > 1e-9 ? (v - mean[j]) / Math.sqrt(sd[j]) : 0)) };
  }

  /** Side whose past sounds are nearest to sound f: {side, votes, k}. Same rule the sound test scores. */
  function soundGuess(pairs, f, k = 5) {
    k = Math.min(k, pairs.length);
    const sc = soundScaler(pairs), q = sc.scale(f);
    const near = pairs.map((x) => [x.side, sc.scale(x.f).reduce((s, v, t) => s + (v - q[t]) ** 2, 0)])
      .sort((a, b) => a[1] - b[1]).slice(0, k);
    const h = near.filter((x) => x[0] === 'H').length;
    const side = h * 2 === k ? near[0][0] : h * 2 > k ? 'H' : 'L';
    return { side, votes: side === 'H' ? h : k - h, k };
  }

  /** Does the sound of a round tell its side? pairs: [{f: number[], side: 'H'|'L'}].
   *  Leave-one-out k-nearest-neighbour guesses each round's side from the other rounds' sounds,
   *  then the same guess is repeated with the sides shuffled to see how often luck does as well. */
  function soundTest(pairs, opts) {
    const k = Math.min((opts && opts.k) || 5, Math.max(1, pairs.length - 2)), perms = (opts && opts.perms) || 200;
    const n = pairs.length, d = n ? pairs[0].f.length : 0;
    const out = { n, k, perms, acc: 0, base: 0, p: 1, sameness: 0, profiles: { H: [], L: [] } };
    if (n < SOUND_MIN_ROUNDS) return out;
    // z-score every feature so loud bands do not dominate the distance
    const sc = soundScaler(pairs), mean = sc.mean;
    const z = pairs.map((x) => sc.scale(x.f));
    // nearest neighbours of each round, computed once and reused for every shuffle
    const nbrs = z.map((a, i) => z.map((b, j) => [j, i === j ? Infinity : a.reduce((s, v, t) => s + (v - b[t]) ** 2, 0)])
      .sort((p, q) => p[1] - q[1]).slice(0, k).map((p) => p[0]));
    const accuracy = (lab) => nbrs.reduce((s, nb, i) => {
      const h = nb.reduce((c, j) => c + (lab[j] === 'H'), 0);
      const guess = h * 2 === k ? lab[nb[0]] : h * 2 > k ? 'H' : 'L';
      return s + (guess === lab[i]);
    }, 0) / n;
    const labels = pairs.map((x) => x.side);
    out.acc = accuracy(labels);
    const hShare = labels.filter((s) => s === 'H').length / n;
    out.base = Math.max(hShare, 1 - hShare);
    const rng = mulberry32((opts && opts.seed) || 5);
    let atLeast = 0;
    for (let t = 0; t < perms; t++) {
      const sh = labels.slice();
      for (let i = sh.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [sh[i], sh[j]] = [sh[j], sh[i]]; }
      if (accuracy(sh) >= out.acc) atLeast++;
    }
    out.p = (atLeast + 1) / (perms + 1);
    // how alike the rounds sound: mean correlation of each sound with the average sound
    const corr = (a, b) => {
      const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
      let sab = 0, saa = 0, sbb = 0;
      a.forEach((v, i) => { sab += (v - ma) * (b[i] - mb); saa += (v - ma) ** 2; sbb += (b[i] - mb) ** 2; });
      return saa && sbb ? sab / Math.sqrt(saa * sbb) : 1;
    };
    out.sameness = pairs.reduce((s, x) => s + corr(x.f, mean), 0) / n;
    for (const side of ['H', 'L']) {
      const g = pairs.filter((x) => x.side === side);
      out.profiles[side] = g.length ? mean.map((_, j) => g.reduce((s, x) => s + x.f[j], 0) / g.length) : [];
    }
    return out;
  }

  /** Every strategy on the whole history, best P/L first. */
  function rankStrategies(hist, opts) {
    return Object.keys(STRATEGIES)
      .map((s) => ({ strategy: s, name: STRATEGIES[s].name, ...backtest(hist, { ...opts, strategy: s }) }))
      .sort((a, b) => b.pnl - a.pnl);
  }

  /** How often the best of all strategies earns at least `pnl` on `rounds` fair rounds, by luck alone. */
  function bestByLuck(pnl, rounds, opts, sessions) {
    const rng = mulberry32(23);
    let hit = 0;
    for (let s = 0; s < sessions; s++) if (rankStrategies(randomRounds(rounds, rng), { ...opts, seed: s + 1 })[0].pnl >= pnl) hit++;
    return hit / sessions;
  }

  /** Walk-forward auto-pick: every `step` rounds, pick the strategy with the best P/L so far
   *  and bet it on the next `step` rounds, which it has not seen. */
  function walkForward(hist, opts, minTrain = 40, step = 20) {
    const out = { bets: 0, wins: 0, pnl: 0, staked: 0, picks: [], curve: [0] };
    for (let t = minTrain; t < hist.length; t += step) {
      let best = null, bestPnl = -Infinity;
      for (const s of Object.keys(STRATEGIES)) {
        const r = backtest(hist, { ...opts, strategy: s, from: 0, to: t });
        if (r.bets && r.pnl > bestPnl) { bestPnl = r.pnl; best = s; }
      }
      if (!best) continue;
      const r = backtest(hist, { ...opts, strategy: best, from: t, to: Math.min(t + step, hist.length) });
      out.bets += r.bets; out.wins += r.wins; out.staked += r.staked;
      r.curve.slice(1).forEach((v) => out.curve.push(out.pnl + v));
      out.pnl += r.pnl;
      out.picks.push({ at: t, strategy: best, pnl: r.pnl });
    }
    out.winRate = out.bets ? out.wins / out.bets : 0;
    out.roi = out.staked ? out.pnl / out.staked : 0;
    return out;
  }

  /** The auto-picker itself on fair simulated dice. */
  function monteCarloWalkForward(opts, sessions, rounds) {
    const rng = mulberry32(opts.seed || 11);
    let pnl = 0, staked = 0, profitable = 0, wins = 0, bets = 0;
    for (let s = 0; s < sessions; s++) {
      const r = walkForward(randomRounds(rounds, rng), { ...opts, seed: s + 1 });
      pnl += r.pnl; staked += r.staked; wins += r.wins; bets += r.bets;
      if (r.pnl > 0) profitable++;
    }
    return { sessions, rounds, roi: staked ? pnl / staked : 0, winRate: bets ? wins / bets : 0, profitable: profitable / sessions, meanPnl: pnl / sessions };
  }

  function monteCarlo(opts, sessions, rounds) {
    const rng = mulberry32(opts.seed || 7);
    const res = [];
    for (let s = 0; s < sessions; s++) {
      const r = backtest(randomRounds(rounds, rng), { ...opts, seed: s + 1 });
      res.push(r);
    }
    const pnls = res.map((r) => r.pnl).sort((a, b) => a - b);
    const staked = res.reduce((a, r) => a + r.staked, 0);
    return {
      sessions, rounds,
      meanPnl: pnls.reduce((a, b) => a + b, 0) / sessions,
      roi: staked ? pnls.reduce((a, b) => a + b, 0) / staked : 0,
      profitable: res.filter((r) => r.pnl > 0).length / sessions,
      median: pnls[sessions >> 1], worst: pnls[0], best: pnls[sessions - 1],
      meanMaxDD: res.reduce((a, r) => a + r.maxDD, 0) / sessions,
      meanWinRate: res.reduce((a, r) => a + r.winRate, 0) / sessions,
    };
  }

  return {
    findDice, readDice, groupRounds, mergeOverlap, sumOf, isTriple, sideOf, SUM_P, theory,
    chiSquareP, binomTest, stats, STRATEGIES, backtest, monteCarlo, mulberry32, randomRounds,
    SOUND_MIN_ROUNDS, soundGuess, soundTest, bestByLuck, nextBet, topFacesForSide, binomUpper, faceEv, faceSignal, rankStrategies, walkForward, monteCarloWalkForward,
  };
});
