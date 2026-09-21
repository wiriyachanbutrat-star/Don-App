'use strict';
// Research helper: pull deep XAU history once (paged 5000 bars/call, paced for
// the 8-credits/min limit) and store it in .cache/ so the tuning scripts never
// touch the API again.        node scripts/fetch-history.js 15min 30000
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { getHistory } = require('../lib/marketData');
const CACHE = path.join(__dirname, '..', '.cache');
fs.mkdirSync(CACHE, { recursive: true });

const [iv, bars] = [process.argv[2], Number(process.argv[3])];
(async () => {
  const t0 = Date.now();
  const c = await getHistory('XAU', iv, bars, { onPage: (n, first) => console.log(`  ${iv}: ${n} bars, back to ${first}`) });
  fs.writeFileSync(path.join(CACHE, `${iv}.json`), JSON.stringify(c));
  console.log(`${iv}: saved ${c.length} bars  ${c[0].time} → ${c[c.length - 1].time}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
