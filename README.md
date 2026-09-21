# Gold Trading System — XAUUSD Smart Entry

ระบบสัญญาณเทรด **XAU/USD** (และ BTC/USD) แบบ top-down price action — คำนวณจากราคาจริง
ไม่มี AI ในเส้นทางตัดสินใจ อินดิเคเตอร์เดียวคือ **EMA50** ที่เหลือเป็น price action ล้วน

## กลยุทธ์

| ชั้น | กรอบเวลา | หน้าที่ |
|---|---|---|
| **Trend** | H4 | EMA50 + ความชัน → **กำหนดทิศทางอย่างเดียว** (ราคาเหนือ/ใต้ EMA50 + slope) |
| **Structure** | H1 | ต้องเป็น HH/HL (BUY) หรือ LH/LL (SELL) |
| **Entry** | M15 | Breakout (BOS) → Pullback (retest) → Action Zone (S/R) → QM → Rejection candle |

**Score /9**

| เงื่อนไข | คะแนน |
|---|---|
| H4 Trend ตรงกัน (บริบท) | +2 |
| H1 Structure ตรงกัน (บริบท) | +1 |
| **ACTION ZONE** — ราคาอยู่ที่แนว S/R | **+2** ถ้าเป็นโซนที่โดนทดสอบ ≥2 ครั้ง / ระดับ HTF (วานนี้ H-L-C) / เลขกลม · **+1** ถ้าเป็น swing เดี่ยว |
| **BREAKOUT** — Break of Structure (BOS) | +1 |
| **PULLBACK** — ย่อกลับมาทดสอบระดับที่ทะลุ | +1 |
| **QM (Quasimodo)** — รูปแบบ over/under ตามทิศทาง + ทะลุแล้ว | +1 |
| Rejection candle (ปิดในโซน 1/3 ที่ถูกทาง) | +1 |

**Filter เข้าเทรด:**
- **BUY ต้อง 8/9 · SELL ต้อง 9/9** (backtest: ฝั่ง SELL ทำผลงานแย่กว่าเกือบทุก TF)
- **ต้องอยู่ในเวลา London+NY (07–21 UTC)** เท่านั้น — Asian session ทองไซด์เวย์
- `8–9` (ผ่าน filter) = STRONG เข้าได้ · `6–7` = WATCH · ต่ำกว่า = NO_TRADE

**Entry/SL/TP:** Entry = ราคาปัจจุบัน · SL พ้นแนว + บัฟเฟอร์ 0.3×ATR (บีบ 1–3×ATR) ·
TP = RR 1:1.6 หรือ swing ตรงข้าม (ไม่เกิน 3R)

## Dashboard — XAUUSD LQ SNIPER (โมเดลหลัก, สลับได้ที่มุมขวาบน)

โมเดล liquidity-sweep ตามสเปก — `lib/lqsniper.js` · คำนวณใน `/api/signal` (field `lqSniper`) ·
สลับกับโมเดล Institutional (เดิม) ด้วยปุ่ม **LQ Sniper / Institutional** บนหน้าเว็บ

```
H1/H4 BIAS → BULLISH: SSL LQ → Sweep → CHOCH/MSS → BOS → QM/OB/FVG → M15 Retest → BUY 🟢
             BEARISH: BSL LQ → Sweep → CHOCH/MSS → BOS → QM/OB/FVG → M15 Retest → SELL 🔴
```

**สูตร (ทุกข้อเป็นกฎที่เทสต์ได้ — ดู `test/selftest.js` ชุด `lq:`)**

| ขั้น | กฎ |
|---|---|
| Bias | โครงสร้าง H1 (HH/HL หรือ LH/LL) เป็นตัวกำหนดฝั่ง · H4 EMA-trend ตรงกัน = เต็ม, สวนกัน/ไม่ชัด = ครึ่ง |
| BSL / SSL | BSL = high สูงสุดของ swing high 2 จุดล่าสุด · SSL = low ต่ำสุดของ swing low 2 จุดล่าสุด |
| Sweep | BUY: `Low < SSL AND Close > SSL` · SELL: `High > BSL AND Close < BSL` (ต้องปิดกลับแล้วยืนอยู่) |
| CHOCH | BUY: ปิด > Lower High ก่อนหน้า (swing high ล่าสุดก่อน sweep) · SELL: ปิด < Higher Low ก่อนหน้า |
| BOS | BUY: ปิด > swing high ก่อนหน้าที่สูงกว่า LH · SELL: ปิด < swing low ก่อนหน้าที่ต่ำกว่า HL |
| QM zone | ระดับ LH/HL ที่ทะลุ ± ATR×0.10 (+ OB = แท่งสวนสุดท้ายก่อน sweep, FVG = ช่องว่าง 3 แท่งใน impulse) |
| Retest | หลัง BOS ราคากลับเข้าโซนแล้วมีแท่งตอบสนอง (BUY: low ≤ โซนบน, ปิด > โซนล่าง และเป็นแท่งเขียว) |
| SL | Sweep Low − ATR×0.15 (SELL: Sweep High + ATR×0.15) |
| TP | TP1 = Previous High/Low ที่ห่างอย่างน้อย 1R · TP2 = BSL/SSL · อ้างอิง TP_RR2 / TP_RR3 ด้วย |
| Entry | โซน Aggressive / Normal / Conservative แสดงเป็นแนวอ้างอิง · สัญญาณเข้าเมื่อ retest ยืนยัน (ราคาตลาดตอนนั้น) |

**คะแนน /100:** H1/H4 Bias 20 · Sweep 25 · CHOCH 15 · BOS 15 · Displacement 10 · QM/OB/FVG 10 (โซนซ้อนกัน = 10, โซนเดี่ยว = 6) · RR≥1:2 (ถึง TP2) 5 ·
`0–59 WAIT · 60–74 SETUP · 75–84 VALID · 85+ SNIPER` — แสดง BUY/SELL เฉพาะ score ≥ 75 **และ** Sweep+CHOCH+BOS+Retest ครบ

### Backtest LQ Sniper — ผลจริง (ไม่ใช่ตัวเลขสวย)

`GET /api/backtest?mode=lqsniper&interval=15min` หรือปุ่มบน dashboard · `runLqSniperBacktest()` เข้าที่ปิดแท่งที่สัญญาณขึ้น, คิดสเปรด,
ปิดครึ่งที่ TP1 เลื่อน SL มา BE, TP2 = BSL/SSL · walk-forward ไม่มี look-ahead · ข้อมูลจาก Twelve Data (`getHistory()` แบ่งหน้าย้อนหลังได้ลึกกว่า 5000 แท่ง)
ใช้สเปกตรงตัว **ไม่จูนพารามิเตอร์**:

| Entry TF (bias จาก) | ช่วงข้อมูล | เทรด | ชนะ | กำไร/ไม้ | PF | Max DD |
|---|---|---|---|---|---|---|
| **H4** (D1 / W1) 🟢 | 33.8 เดือน | 29 | 65% | **+0.58R** | **3.1** | 3R |
| **M15** (H1 / H4) 🟡 ตรงสเปก | 10.7 เดือน | 104 | 50% | +0.20R | 1.5 | 10.7R |
| M30 (H1 / H4) 🟡 | 10.7 เดือน | 71 | 43% | +0.11R | 1.3 | 7.6R |
| H1 (H4 / D1) ⚠️ | 18.7 เดือน | 71 | 39% | +0.05R | 1.1 | 9.6R |

**อ่านให้ถูก:**
- **M15 (TF ตามสเปก) เป็นบวกโดยรวม** และทั้งฝั่ง BUY/SELL ชนะ ~50% เท่ากัน (ไม่ใช่แค่ทองขาขึ้น) — ดีกว่าทุกโมเดลก่อนหน้าบน TF เล็ก แต่ **แบ่งครึ่งข้อมูล
  แล้วครึ่งแรก (in-sample, 65 เทรด) +0.30R / PF 1.9 ส่วนครึ่งหลัง (out-of-sample, 40 เทรด) เหลือ +0.05R / PF 1.1** — edge อาจกำลังหดหรือเป็นแค่ noise ของ sample เล็ก (SE ต่อไม้ ~0.15R)
- **H4 แรงที่สุดแต่ออกน้อย** (~0.9 เทรด/เดือน, 29 เทรด — sample เล็ก; ครึ่งหลัง 10 เทรด +0.18R / PF 1.4 ก็อ่อนลงเช่นกัน)
- ลองขยับพารามิเตอร์ทีละตัว (sweep lookback, retest bars, zone/SL buffer, min-TP1, partial, hold time, session, ฝั่ง) แล้ว **ไม่มีตัวไหนดีขึ้นทั้งสองครึ่งอย่างมีนัยสำคัญ**
  (hold time เปลี่ยนผลแบบสวิงคนละทิศต่อ TF) จึงเลือกไม่จูน — เพราะสิ่งที่จูนได้ในข้อมูลชุดเดียวมักเป็น overfit
- ทำซ้ำได้: `node scripts/fetch-history.js 15min 30000` แล้ว `node scripts/lq-sweep.js 15min`
- หน้าเว็บแสดงระดับหลักฐานต่อ TF (`lqSniper.evidence`: good / weak / none) ทุกครั้ง — M15/M30 ป้าย 🟡 (บวกแต่บาง), H1 ⚠️, H4 ✅

## Dashboard — Institutional Accumulation / Distribution Model

หน้าแรก (`/`) แสดงโมเดล **"ธนาคารสะสม/กระจายทอง"** — คิดจาก payload เดิมของ `/api/signal`
(field `institutional`, คำนวณใน `lib/strategy.js` → `institutionalModel(side, …)`).
2 ทิศทาง: H4 ขาขึ้น → โหมด **เข้าซื้อ** (ACCUMULATION) · H4 ขาลง → โหมด **เข้าขาย** (DISTRIBUTION) ·
ไม่ชัด → "ยังไม่มีโซน" (NO_TREND) · ป้ายสถานะ: เข้าซื้อ / เข้าขาย / รอ

**Institutional Score /100** — Workflow: HTF Trend → Liquidity → Sweep → QM/Zone → MSS/BOS → Retest → ENTRY

| องค์ประกอบ | คะแนน | ซื้อ / ขาย |
|---|---|---|
| Trend & MA Stack (gate) | +15 | trend TF + การเรียงตัว EMA 9/21/50/200 บน entry TF (ราคา>9>21>50>200 = เต็ม) |
| Liquidity Sweep | +20 | กวาดใต้ Low แล้ว reclaim / กวาดเหนือ High แล้ว reject |
| QM / Demand·Supply Zone | +20 | Quasimodo ตามทิศทาง (ทะลุแล้ว) หรือราคาอยู่ในโซน |
| Market Structure Shift | +20 | BOS + โครงสร้าง TF ถัดไปตามทิศทาง |
| Momentum & Displacement | +15 | แท่งเขียว/แดง > 1.3×ATR (+5) · วอลุ่ม (+3) · MACD histogram/cross ตามทาง (+4) · RSI >50/<50 (+3) |
| Pullback / Retest | +10 | ย่อ/เด้งมาทดสอบระดับที่ทะลุ หรือย่อเข้า EMA21/50 ในเทรนด์ที่ MA เรียงตัว |

`≥ 64` = STRONG ZONE · `42–63` = กำลังก่อตัว · `< 42` = รอ ·
`institutional.entryPlan` = จุดเข้าที่ใกล้ + confluent ที่สุด (โซน/POC/EMA21/EMA50/BOS/QM) + ธง `armed`
(MA + MACD + RSI ต้องหันทางเทรดครบ) · Volume Profile POC + Value Area (`institutional.poc`, `.valueArea`)
เข้าโซน STRONG → dashboard เรียก AI (`/api/commentary`) อ่านเกม + ชี้จังหวะเข้าอัตโนมัติ 1 ครั้ง/แท่ง

**Entry trigger (`institutional.entrySignal`)** — ระบบ *ไม่* บอกให้เข้าแค่เพราะ score สูง
ต้องครบทุกข้อ (จูนจาก 5000-bar sweep ให้ win rate สูงสุดที่ยังมีจำนวนเทรดพอเชื่อถือได้):
setup score ≥ 50 · อยู่ในเวลาเทรด (London+NY) · ADX ≥ 18 · **MA 9/21/50/200 เรียงตัว ≥ 3/4** ·
ราคาอยู่ที่ระดับสำคัญ (โซน/POC/EMA/BOS) · แท่ง rejection ปิดยืนยัน · MACD histogram หันทางเทรด ·
**RSI ยืนยันฝั่ง** (BUY ต้อง >55, SELL ต้อง <45 — ไม่ใช่แค่ไม่สุดขั้ว) · SELL ต้องหลุด EMA200 ก่อน
`entrySignal.fire` = true → เข้าได้ · ไม่ครบ → `entrySignal.blockers` บอกว่าขาดอะไร

MA-เรียงตัว + RSI-ยืนยัน คือ 2 ตัวกรองที่ยกเปอร์เซ็นต์ชนะได้มากสุดในการ sweep — ทำให้ trigger
เข้มขึ้น (เทรดน้อยลง) แลกกับความแม่นที่สูงขึ้นชัดเจน (ดูตารางด้านล่าง)

**Trade plan (เมื่อ trigger ยิง):** SL พ้นโครงสร้าง (ขอบโซน/swing − 0.4×ATR) · **TP1** = target โครงสร้างที่ 1.2–2.5R
(ปิดครึ่ง แล้วเลื่อน SL มา BE) · TP2 ≈ 2.5R · TP3 ≈ 4.5R runner

**Backtest โมเดล Trigger** — `GET /api/backtest?mode=trigger&interval=4h` หรือปุ่มบน dashboard ·
`runTriggerBacktest()` เข้าเฉพาะเมื่อ `entrySignal.fire`, คิดสเปรด, ปิดครึ่งที่ TP1 + BE runner:

| Entry TF | ช่วง | เทรด | Win rate | กำไร/ไม้ | รวม (R) | PF | Max DD |
|---|---|---|---|---|---|---|---|
| **H4** ✅ | ~2.8 ปี | 25 | **65%** | **+0.62R** | +15.5R | **2.9** | **~4R** |
| **M30** ✅ (sample เล็ก) | ~3.5 เดือน | 13 | 55% | +0.32R | +4.2R | 1.8 | ~5R |
| H1 ❌ | ~7 เดือน | 16 | 21% | −0.54R | −8.7R | 0.31 | 9.9R |
| M15 ❌ | ~1.7 เดือน | 13 | 13% | −0.39R | −5.1R | 0.43 | 6R |

M30 ใช้เกณฑ์เดียวกับ H4 **บวก** "โครงสร้าง TF ถัดไป (H1) ต้องเห็นด้วยกับทิศทาง" (`requireStructAgree`) —
ไม่มีตัวกรองไหนกู้ H1/M15 ได้ (ลองแล้ว >10 คอนฟิกต่อ TF รวมตัวกรองเดียวกันนี้ด้วย ยังติดลบทุกแบบ)
ทั้ง `institutional.entrySignal.reliable` และ dashboard บอกสถานะนี้ตรง ๆ ต่อกรอบเวลา — เลือกได้ทั้ง 4
TF แต่ระบบจะไม่เรียก M15/H1 ว่า "แนะนำ" เพราะ backtest ยังไม่พบ edge จริง ๆ

### Mean-reversion (ทดลอง, ยังไม่แนะนำ)

ลองมุมตรงข้าม — เทรนด์ตามไม่เวิร์กบน TF เล็ก ลองเก็งกำไรสวนกลับ (fade) แทน: `strategy.meanReversion()`
เข้าเมื่อราคาแตะขอบ Bollinger Band (20, 2σ) พร้อม RSI สุดขั้ว (≤32 หรือ ≥68) + แท่ง rejection ยืนยัน
**เฉพาะตอนตลาดไซด์เวย์** (ADX ≤ 22 — ตรงข้ามกับตัวกรอง trend-following) เป้าคือกลับไปเส้นกลาง Band
(TP1) แล้วรันไปฝั่งตรงข้าม (TP2) · เทสต์ผ่าน `GET /api/backtest?mode=meanreversion` หรือ
`runMeanReversionBacktest()`

**ผล: ยังไม่พบ edge เป็นบวก** —
- เข้มตามที่ออกแบบ (ADX≤22): แทบไม่มีสัญญาณเลย (0–7 เทรดใน 1.7–6.9 เดือน) เพราะทองปี 2026 เป็นเทรนด์แรง
  แทบไม่มีช่วงไซด์เวย์ให้เทรด — sample เล็กเกินจะสรุปได้
- ผ่อน ADX ให้ได้ sample มากขึ้น (≤30–40): เทรดได้ 8–27 ครั้ง แต่ **ติดลบชัดเจนทุกกรณี**
  (win 16–43%, exp −0.3 ถึง −0.5R) — และยิ่งผ่อนยิ่งแย่ลง สอดคล้องกับที่คาด: สวนเทรนด์แรงย่อมโดนบด

สรุป: mean reversion ไม่ใช่คำตอบสำหรับทองช่วงนี้ เพราะตลาดเทรนด์ ไม่ใช่ไซด์เวย์ — เก็บโค้ด/เทสต์ไว้
ให้เรียกดูได้ (เผื่อเจอช่วงตลาดไซด์เวย์จริงในอนาคต) แต่ไม่ผูกเข้ากับ `entrySignal`/dashboard สด

**เพดานที่ทดสอบได้จริง (sweep หลายสิบคอนฟิก): ~65–67%** ด้วยตัวกรอง MA เรียงตัว ≥3/4 + RSI ยืนยันฝั่ง
บน H4 — เข้มกว่านี้ (score≥70, ADX≥25, rr≥1.6, ...) เทรดเหลือ 6–15 ครั้งใน 34 เดือน ซึ่งน้อยเกินจะเชื่อถือ
ตัวเลขได้ (win rate แกว่ง 0–47% เพราะ sample เล็ก) **ไม่มีคอนฟิกไหนแตะ 80% แบบมี sample ที่เชื่อถือได้**
— mechanical gold system ที่กำไรจริงระยะยาวปกติอยู่ 45–65% ไม่ใช่ 80% · กำไรมาจาก **PF สูง**
(ไม้ชนะใหญ่กว่าไม้แพ้) ไม่ใช่ชนะบ่อย · H1 ลงมาไม่มี edge เลย ไม่ว่าจะกรองแค่ไหน ·
`runTriggerBacktest()` รับ `extraFilter(institutional, entrySignal) => bool` เพิ่มเติมได้
สำหรับทดลองเกณฑ์ของตัวเอง (ดูสคริปต์ทดลองในประวัติ commit)

กรอบเวลาที่เลือกได้บน dashboard = **Entry TF** (M15/M30/H1/H4) — Structure & Trend TF เลื่อนตามอัตโนมัติ
เช่น เลือก M15 → Structure=H1, Trend=H4 (ตรงตาม spec)

## Backtest — `/api/backtest` + ปุ่มบน dashboard

walk-forward, ไม่มี look-ahead (แต่ละแท่งเห็นเฉพาะข้อมูลก่อนหน้า, 2 กรอบ TF บนตัดตามเวลาปิดจริง),
จำลองผลถึง SL/TP + time-stop 48 แท่ง, คิดเป็นหน่วย **R**

ผลทดสอบทอง (5000 แท่ง, ~ก.ค.–ก.ย. 2026) — **หลังใส่ session filter + S/R zones + BUY-bias + rejection ที่เข้มขึ้น**:

| Entry TF | เทรด | Win | Expectancy | Profit Factor | รวม | Max DD |
|---|---|---|---|---|---|---|
| **H4** | 129 | 49% | +0.29R | 1.58 | **+37R** ✅ | 6.4R |
| **M15 (spec)** | 31 | 50% | **+0.29R** | **1.60** | +8.9R | **3.3R** |
| M30 | 37 | 47% | +0.21R | 1.41 | +7.9R | 5.2R |
| H1 | 37 | 26% | −0.22R | 0.67 | −8.3R ❌ | 11.3R |

**M15 spec: จากเสมอตัว (+0.02R) → +0.29R/ไม้, PF 1.6, drawdown ครึ่งเดียว** — ปรับปรุงชัดวัดได้
H1 ยังเป็น TF ที่แย่สุด (หลีกเลี่ยง) · session filter ยกคุณภาพต่อไม้ทุก TF

*ตัวอย่างเดียว 1 ช่วงตลาด (~2 เดือน) — เป็นแนวโน้ม ไม่ใช่คำรับประกัน*

## Pine Script

`XAUUSD-SmartEntry.pine` — indicator v5 สำหรับ TradingView (ใส่บนชาร์ต M15/M30/H1 XAUUSD):
EMA50, dashboard H4/H1/M15 + session + score, prior-day H-L-C + round numbers เป็น S/R,
SELL ต้อง 9/9, session filter, label BUY/SELL + เส้น Entry/SL/TP + RR, ไม่ซ้ำในโซนเดิม, alertcondition

## AI (ตัวเลือก)

ถ้าตั้ง `ANTHROPIC_API_KEY` → ปุ่ม "ขอคำวิเคราะห์เชิงลึกจาก AI" บน dashboard — Claude อธิบาย setup
เป็นภาษาไทย **ไม่เปลี่ยนคำตัดสินหรือตัวเลข** commentary อย่างเดียว

## รันในเครื่อง

```
npm install
cp .env.example .env      # ใส่ TWELVE_DATA_API_KEY
npm start                 # http://localhost:3000
npm test
```

## โครงสร้าง

| ไฟล์ | หน้าที่ |
|---|---|
| `lib/indicators.js` | EMA/RSI/ATR/ADX/MACD/Bollinger + swings/marketStructure/rejection/breakAndRetest |
| `lib/lqsniper.js` | XAUUSD LQ Sniper: bias → sweep → CHOCH → BOS → QM/OB/FVG → retest, คะแนน /100 |
| `scripts/` | `fetch-history.js` (ดึงข้อมูลลึกลง `.cache/`) · `lq-sweep.js` (วิจัย LQ Sniper แบบ in/out-of-sample) |
| `lib/strategy.js` | XAUUSD Smart Entry: top-down 3 TF, checklist /9, gate, Entry/SL/TP |
| `lib/marketData.js` | ดึง 3 กรอบเวลาจาก Twelve Data + แคช + dedupe |
| `lib/backtest.js` | walk-forward backtest คืนสถิติหน่วย R |
| `lib/aiCommentary.js` | (ตัวเลือก) Claude อธิบาย setup — commentary เท่านั้น |
| `server.js` | Express: `/api/signal` `/api/mtf` `/api/backtest` `/api/commentary` `/api/health` + email |
| `dashboard.html` | หน้าเว็บหน้าเดียว |
| `XAUUSD-SmartEntry.pine` | เวอร์ชัน TradingView |
| `test/selftest.js` | ชุดทดสอบ |

## API

- `GET /api/signal?asset=XAU&interval=15min` — setup เต็มของ Entry TF เดียว
- `GET /api/mtf?asset=XAU` — สรุป Entry TF 15m/1h/4h/1d
- `GET /api/backtest?asset=XAU&interval=4h&bars=5000` — ทดสอบย้อนหลัง (แคช 30 นาที)
- `GET /api/commentary?asset=XAU&interval=15min` — คำอธิบาย AI (ต้องมี `ANTHROPIC_API_KEY`)
- `GET /api/health`

ไม่ใช่คำแนะนำการลงทุน
