/* DiceStats UI. All maths lives in core.js. */
(function () {
  'use strict';
  const C = window.DiceCore;
  const $ = (id) => document.getElementById(id);
  // dice drawn as SVG; 1 and 4 have red pips like the game
  const PIPS = { 1: [[50, 50]], 2: [[29, 29], [71, 71]], 3: [[27, 27], [50, 50], [73, 73]], 4: [[29, 29], [71, 29], [29, 71], [71, 71]],
    5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[29, 25], [71, 25], [29, 50], [71, 50], [29, 75], [71, 75]] };
  const DIE = (n, size = 22) => `<svg class="die" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${n}">`
    + '<rect x="4" y="4" width="92" height="92" rx="20" fill="var(--die)" stroke="var(--die-edge)" stroke-width="4"/>'
    + PIPS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${n === 1 ? 14 : 9.5}" fill="var(${n === 1 || n === 4 ? '--pip-red' : '--pip'})"/>`).join('') + '</svg>';
  const pct = (x, d = 1) => (x * 100).toFixed(d) + '%';
  const money = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  // ---------- state ----------
  const KEY = 'dicestats.v1';
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  let history = Array.isArray(saved.history) ? saved.history : [];
  const settings = Object.assign({ strategy: 'follow', money: 'flat', unit: 10, maxSteps: 7, payout: 1, tripleKills: true, axis: 'col', order: 'ltr', whiteTh: 225 }, saved.settings || {});
  // 'best' follows whichever system leads the ranking table; switch existing users to it once
  if (!settings.autoBest) { settings.strategy = 'best'; settings.autoBest = true; }
  const betOpts = () => ({ money: settings.money, unit: +settings.unit, maxSteps: +settings.maxSteps, payout: +settings.payout, tripleKills: settings.tripleKills });
  const activeStrategy = () => (settings.strategy === 'best' ? C.rankStrategies(history, betOpts())[0].strategy : settings.strategy);
  // whiteness is measured per picture now; move users off the old fixed 225 once
  if (!settings.whiteAuto) { settings.whiteTh = 0; settings.whiteAuto = true; }
  const save = () => localStorage.setItem(KEY, JSON.stringify({ history, settings }));

  // ---------- capture source ----------
  const view = $('view'), ctx = view.getContext('2d');
  const grab = document.createElement('canvas'), gctx = grab.getContext('2d', { willReadFrequently: true });
  let source = null;          // HTMLVideoElement or HTMLImageElement
  let sel = null;             // {x,y,w,h} in source pixels
  let drag = null;
  let overlay = [];           // detected dice in source pixels
  let rafId = 0;

  function srcSize() {
    if (!source) return [0, 0];
    return source.videoWidth !== undefined ? [source.videoWidth, source.videoHeight] : [source.naturalWidth, source.naturalHeight];
  }
  // keepSel: a new screenshot of the same size keeps the box dragged on the previous one
  function setSource(s, keepSel) {
    const [pw, ph] = srcSize();
    if (source && source.srcObject) source.srcObject.getTracks().forEach((t) => t.stop());
    source = s; overlay = [];
    const [w, h] = srcSize();
    if (!(keepSel && sel && pw === w && ph === h)) sel = null;
    $('empty').hidden = true; view.hidden = false;
    $('btnRead').disabled = !sel; $('auto').disabled = !sel;
    cancelAnimationFrame(rafId);
    const loop = () => { draw(); if (source && source.srcObject) rafId = requestAnimationFrame(loop); };
    loop();
  }
  function draw() {
    const [w, h] = srcSize();
    if (!w) return;
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    ctx.drawImage(source, 0, 0);
    const lw = Math.max(1.5, w / 600);
    if (sel) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(sel.x, sel.y, sel.w, sel.h); ctx.fill('evenodd');
      ctx.strokeStyle = '#257de0'; ctx.lineWidth = lw * 1.5; ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
      ctx.restore();
    }
    ctx.save();
    ctx.lineWidth = lw;
    ctx.font = `bold ${Math.max(11, Math.round(w / 90))}px system-ui`;
    for (const d of overlay) {
      ctx.strokeStyle = d.ok ? '#00b894' : '#ec4647';
      ctx.strokeRect(d.x, d.y, d.w, d.h);
      const label = d.ok ? String(d.pips) : '?';
      const tw = ctx.measureText(label).width + 6;
      ctx.fillStyle = d.ok ? '#00805f' : '#c0281f';
      ctx.fillRect(d.x, d.y - 14, tw, 14);
      ctx.fillStyle = '#fff'; ctx.fillText(label, d.x + 3, d.y - 3);
    }
    ctx.restore();
  }
  function toSrc(ev) {
    const r = view.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * view.width / r.width, y: (ev.clientY - r.top) * view.height / r.height };
  }
  view.addEventListener('pointerdown', (ev) => { if (!source) return; view.setPointerCapture(ev.pointerId); drag = toSrc(ev); sel = null; overlay = []; draw(); });
  view.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const p = toSrc(ev);
    sel = { x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) };
    if (!(source && source.srcObject)) draw();
  });
  view.addEventListener('pointerup', () => {
    drag = null;
    if (sel && (sel.w < 15 || sel.h < 15)) sel = null;
    if (sel) { sel = { x: Math.round(sel.x), y: Math.round(sel.y), w: Math.round(sel.w), h: Math.round(sel.h) }; readRegion(false); }
    $('btnRead').disabled = !sel; $('auto').disabled = !sel;
    if (!sel) $('auto').checked = false;
    draw();
  });

  $('btnShare').onclick = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        // ask for full resolution: a downscaled capture makes small dice unreadable
        video: { frameRate: 5, width: { ideal: 3840 }, height: { ideal: 2160 }, resizeMode: 'none' }, audio: true,
      });
      const v = document.createElement('video');
      v.muted = true; v.srcObject = stream; await v.play();
      stream.getVideoTracks()[0].addEventListener('ended', () => { $('auto').checked = false; document.body.classList.remove('live'); });
      setSource(v);
      startListening(stream);
    } catch (e) { $('readOut').textContent = 'แชร์หน้าจอไม่สำเร็จ: ' + e.message; }
  };
  // phones and tablets cannot share their screen from a web page: offer the camera and screenshots instead
  if (!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)) {
    $('btnShare').hidden = true;
    $('btnCam').classList.add('primary');
    $('mobileHint').hidden = false;
  }
  $('btnCam').onclick = async () => {
    if (!window.isSecureContext || !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) {
      $('readOut').textContent = 'เปิดกล้องได้เฉพาะลิงก์ https:// (หรือ localhost) — ใช้วิธีแคปหน้าจอแล้วกด "เปิดรูป" แทน'; return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.srcObject = stream; await v.play();
      stream.getVideoTracks()[0].addEventListener('ended', () => { $('auto').checked = false; document.body.classList.remove('live'); });
      setSource(v);
      $('readOut').innerHTML = '<div class="muted">ตั้งกล้องให้นิ่ง (วางบนขาตั้ง) แล้วลากกรอบครอบลูกเต๋าในแถบประวัติบนจอ · ถ้าอ่านไม่เจอ ระบบจะลองลดค่าความขาวให้เอง</div>';
    } catch (e) { $('readOut').textContent = 'เปิดกล้องไม่สำเร็จ: ' + e.message; }
  };
  const loadImage = (blob) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img); img.onerror = rej;
    img.src = URL.createObjectURL(blob);
  });
  // One or many screenshots. With a remembered box, each is read and its new rounds added when it joins the history.
  async function loadImages(blobs) {
    const notes = [];
    for (const b of blobs) {
      let img;
      try { img = await loadImage(b); } catch { notes.push('เปิดรูปไม่ได้ 1 ไฟล์'); continue; }
      setSource(img, true);
      if (!sel) { if (blobs.length > 1) notes.push('ลากกรอบบนรูปนี้ก่อน แล้วเปิดรูปที่เหลืออีกครั้ง'); break; }
      const res = readStrip();
      draw();
      if (!res || !res.rounds.length) { notes.push('รูปหนึ่งอ่านไม่เจอลูกเต๋า'); continue; }
      if (res.unsure) { showRead(res, '<div class="muted">รูปนี้อ่านไม่แน่นอน จึงยังไม่เพิ่มให้เอง</div>'); return; }
      const m = C.mergeOverlap(history, res.rounds);
      if (history.length && m.overlap === 0) { showRead(res, '<div class="warn">รูปนี้ไม่ต่อกับประวัติ (อาจข้ามหลายตา หรืออ่านผิด) — ตรวจแล้วกดเพิ่มเอง</div>'); return; }
      addRounds(m.added);
      notes.push(`เพิ่ม ${m.added.length} ตาใหม่`);
    }
    if (sel && notes.length) $('readOut').innerHTML = `<div>${notes.join(' · ')}</div><div class="muted">แคปหน้าจอเกมครั้งต่อไปแล้วเปิดรูปได้เลย ระบบจำกรอบไว้แล้ว</div>`;
    else if (notes.length) $('readOut').textContent = notes.join(' · ');
  }
  $('file').onchange = (e) => {
    const files = [...e.target.files].sort((a, b) => a.lastModified - b.lastModified);
    e.target.value = '';
    if (files.length) loadImages(files);
  };
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData || {}).items || []].find((i) => i.type.startsWith('image/'));
    if (item) loadImages([item.getAsFile()]);
  });

  // ---------- reading ----------
  function readStrip() {
    const [w, h] = srcSize();
    if (!sel || !w) return null;
    if (grab.width !== w || grab.height !== h) { grab.width = w; grab.height = h; }
    gctx.drawImage(source, 0, 0);
    const x = Math.max(0, sel.x), y = Math.max(0, sel.y);
    const img = gctx.getImageData(x, y, Math.min(sel.w, w - x), Math.min(sel.h, h - y));
    // whiteness 0 = measured from the picture each time, so screenshots and camera pictures both read
    const res = C.readDice(img, { whiteTh: +settings.whiteTh || 0, axis: settings.axis, reverse: settings.order === 'rtl' });
    overlay = res.dice.map((d) => ({ ...d, x: d.x + x, y: d.y + y }));
    return res;
  }
  const roundChip = (r) => {
    const s = C.sumOf(r), side = C.isTriple(r) ? 'T' : C.sideOf(r);
    const name = C.isTriple(r) ? `ตอง (${C.sideOf(r) === 'H' ? 'สูง' : 'ต่ำ'})` : side === 'H' ? 'สูง' : 'ต่ำ';
    return `<span class="chip"><span class="d">${r.map((n) => DIE(n)).join('')}</span><span>${s}</span><span class="tag ${side}">${name}</span></span>`;
  };
  let lastRead = null;
  function readRegion(isAuto) {
    const res = readStrip();
    if (!source || !source.srcObject) draw();
    if (!res) return null;
    lastRead = res;
    if (!isAuto) showRead(res);
    return res;
  }
  function showRead(res, note) {
    const out = $('readOut');
    if (!res.found) { out.innerHTML = '<div class="warn">ไม่พบลูกเต๋าในกรอบ — ลองลากกรอบให้ครอบเฉพาะลูกเต๋า หรือลดค่า "ความขาวหน้าเต๋า"</div>'; return; }
    const m = C.mergeOverlap(history, res.rounds);
    out.innerHTML = `
      <div>พบลูกเต๋า ${res.found} ลูก → อ่านได้ <b>${res.rounds.length}</b> ตา${res.bad.length ? ` · ข้าม ${res.bad.length} กลุ่มที่อ่านไม่ครบ (กรอบแดง/ลูกถูกตัดขอบ)` : ''}</div>
      <div class="chips" style="margin:6px 0">${res.rounds.map(roundChip).join('')}</div>
      ${res.unsure && res.rounds.length ? `<div class="warn">${res.tooDark ? 'ภาพมืดเกินไป — เพิ่มความสว่างจอหรือแสง' : 'ผลอ่านไม่นิ่ง (อ่านซ้ำได้ไม่ตรงกัน)'} · ตรวจตัวเลขทุกลูกก่อนกดเพิ่ม · ระบบจะไม่เพิ่มให้เองจนกว่าจะอ่านได้แน่นอน</div>` : ''}
      ${note || ''}
      <div class="row">
        <button class="primary" id="addNew" ${m.added.length ? '' : 'disabled'}>เพิ่มเฉพาะตาใหม่ (${m.added.length} ตา${history.length ? `, ซ้อนกับประวัติ ${m.overlap} ตา` : ''})</button>
        <button id="addAll" ${res.rounds.length ? '' : 'disabled'}>เพิ่มทั้งหมด ${res.rounds.length} ตา</button>
      </div>
      <div>ตรวจตัวเลขบนกรอบเขียวในภาพว่าตรงกับลูกเต๋าจริงก่อนเพิ่ม</div>`;
    $('addNew').onclick = () => { addRounds(m.added); showRead(res); };
    $('addAll').onclick = () => { addRounds(res.rounds); showRead(res); };
  }

  // auto: add only when the strip reads the same twice in a row and it overlaps the history
  let autoTimer = 0, prevKey = '', mergedKey = '';
  $('auto').onchange = (e) => {
    clearInterval(autoTimer);
    document.body.classList.toggle('live', e.target.checked);
    if (!e.target.checked) return;
    prevKey = ''; mergedKey = '';
    autoTimer = setInterval(() => {
      if (!$('auto').checked) return clearInterval(autoTimer);
      const res = readRegion(true);
      if (!res || !res.rounds.length || res.unsure) { if (res && res.unsure && res.rounds.length) showRead(res); return; }
      const key = JSON.stringify(res.rounds);
      if (key !== prevKey) { prevKey = key; return; }   // wait until stable
      if (key === mergedKey) return;
      const m = C.mergeOverlap(history, res.rounds);
      if (history.length && m.overlap === 0) {
        showRead(res, '<div class="warn">อ่านอัตโนมัติหยุดเพิ่ม: ผลชุดนี้ไม่ต่อกับประวัติเดิม (อาจอ่านผิด 1 ลูก หรือพลาดหลายตา) — ตรวจแล้วกดเพิ่มเอง</div>');
        return;
      }
      mergedKey = key;
      if (m.added.length) addRounds(m.added);
      pairSound(m.added);
      showRead(res, `<div class="muted">อัตโนมัติ: เพิ่ม ${m.added.length} ตาใหม่ เวลา ${new Date().toLocaleTimeString('th-TH')}</div>`);
    }, 2000);
  };
  $('btnRead').onclick = () => readRegion(false);

  // ---------- history ----------
  function addRounds(rs) { if (!rs.length) return; history = history.concat(rs.map((r) => r.slice())); save(); renderAll(); }
  let picks = [];
  $('diceBtns').innerHTML = [1, 2, 3, 4, 5, 6].map((n) => `<button data-n="${n}" title="${n}" aria-label="ลูกเต๋า ${n}">${DIE(n, 30)}</button>`).join('');
  $('diceBtns').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    picks.push(+b.dataset.n);
    if (picks.length === 3) { addRounds([picks]); picks = []; }
    $('pending').innerHTML = picks.length ? 'กำลังกรอก ' + picks.map((n) => DIE(n, 18)).join('') : '';
  };
  $('btnUndo').onclick = () => { history.pop(); save(); renderAll(); };
  $('btnClear').onclick = () => { if (history.length && confirm(`ล้างประวัติทั้งหมด ${history.length} ตา?`)) { history = []; save(); renderAll(); } };
  $('btnExport').onclick = () => {
    const csv = 'round,d1,d2,d3,sum,side\n' + history.map((r, i) => `${i + 1},${r.join(',')},${C.sumOf(r)},${C.isTriple(r) ? 'triple' : C.sideOf(r) === 'H' ? 'high' : 'low'}`).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `dice-history-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
  $('importFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    // lines of "d1,d2,d3" or this app's export "round,d1,d2,d3,sum,side"
    const use = (await f.text()).split(/\r?\n/).map((l) => l.split(/[,;\s]+/).filter((c) => /^\d+$/.test(c)).map(Number))
      .map((n) => (n.length >= 4 ? n.slice(1, 4) : n))
      .filter((r) => r.length === 3 && r.every((x) => x >= 1 && x <= 6));
    if (!use.length) return alert('ไม่พบข้อมูลลูกเต๋าในไฟล์');
    if (confirm(`นำเข้า ${use.length} ตา ต่อท้ายประวัติเดิม?`)) addRounds(use);
  };

  // ---------- rendering ----------
  const tip = $('tip');
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (!t) { tip.style.display = 'none'; return; }
    tip.textContent = t.dataset.tip; tip.style.display = 'block';
    tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = (e.clientY + 14) + 'px';
  });

  function renderNext() {
    const th = C.theory(settings);
    const pT = 6 / 216;
    const tile = (cls, label, p, c) => `<div class="tile"><span class="tag ${cls}">${label}</span><b>${pct(p)}</b><div class="bar"><i style="--v:${(p * 100).toFixed(1)}%;--c:${c}"></i></div></div>`;
    $('next').innerHTML = tile('H', 'สูง 11–18', th.pWin, 'var(--series-1)') + tile('L', 'ต่ำ 3–10', th.pWin, 'var(--series-2)') + tile('T', 'ตองใดก็ได้', pT, 'var(--text-faint)')
      + `<div class="note">แทงสูง/ต่ำ 100 บาท ได้คืนเฉลี่ย <span class="ev ${th.ev < 0 ? 'neg' : 'pos'}">${money(th.ev * 100)} บาท</span>
        (จ่าย 1:${settings.payout}${settings.tripleKills ? ', ตองเจ้ามือกิน' : ''}) — ไม่มีสูตรไหนเปลี่ยนตัวเลขนี้ได้</div>`;
    renderNextNumbers();
  }

  // chance that every given face shows on the three dice of one fair round (counted over all 216 rolls)
  function allShowP(faces) {
    let hit = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) if (faces.every((f) => f === a || f === b || f === c)) hit++;
    return hit / 216;
  }

  // what the sound says about the round in play; a side only once the sound test proves it beats luck
  function soundLine() {
    if (typeof soundPairs === 'undefined') return '';
    const n = soundPairs.length, t = soundResult();
    let msg;
    if (!audio && !n) msg = '<span class="muted">ไม่ได้ฟังเสียง — แชร์แท็บเกมพร้อมเสียงเพื่อใช้แท็บทดสอบเสียง</span>';
    else if (!t) msg = `<span class="muted">จับคู่เสียงได้ ${n} จาก ${C.SOUND_MIN_ROUNDS} ตาที่ต้องใช้ — ยังวิเคราะห์ไม่ได้</span>`;
    else if (!soundLeaks(t)) msg = `<b class="flag">เสียงไม่บอกผล</b> <span class="muted">(ทายจากเสียงถูก ${pct(t.acc)} จาก ${n} ตา, p = ${t.p.toFixed(3)}) — ไม่ใช้เสียงในการแนะนำ</span>`;
    else {
      const ev = audio && audio.events.filter((e) => e.t > Date.now() - 60000).reduce((a, b) => (!a || b.energy > a.energy ? b : a), null);
      if (!ev) msg = `<b class="ok">เสียงบอกผลได้</b> <span class="muted">(ถูก ${pct(t.acc)}, p = ${t.p.toFixed(3)}) — รอเสียงเขย่าของตาถัดไป</span>`;
      else {
        const g = C.soundGuess(soundPairs, soundFeature(ev));
        msg = `<b class="ok">เสียงตานี้คล้ายตาที่ออก <span class="tag ${g.side}">${g.side === 'H' ? 'สูง' : 'ต่ำ'}</span></b>
          <span class="muted">(${g.votes} ใน ${g.k} เสียงที่ใกล้สุด · ในอดีตทายจากเสียงถูก ${pct(t.acc)}) — ใช้ได้เฉพาะเสียงที่เกิดก่อนรู้ผล</span>`;
      }
    }
    return `<p>เสียง: ${msg}</p>`;
  }

  // Always shows dice: the most frequent face so far, and whether that is more than luck.
  function renderFacePick() {
    const s = C.faceSignal(history), p = s.pick;
    const pAny = 1 - (5 / 6) ** 3;
    const fairEv = pct(C.faceEv(1 / 6), 2).replace('-', '−');
    // what the system chosen in section 5 would bet next; it is a rule, not a forecast
    const active = activeStrategy();
    const side = C.nextBet(history, active);
    const rule = `<p>สูตรในแท็บทดสอบสูตร "${C.STRATEGIES[active].name}" → ตาต่อไปสูตรนี้แทง: <b>${side ? (side === 'H' ? 'สูง' : 'ต่ำ') : 'ไม่แทง (ยังไม่เข้าเงื่อนไข)'}</b>
      <span class="muted">(โอกาสชนะ ${pct(C.theory(settings).pWin)} เท่ากับแทงอีกข้าง)</span></p>`;
    if (!s.n) { $('facePick').innerHTML = `<p class="muted">เพิ่มประวัติก่อน แล้วหน้าลูกเต๋าจะขึ้นที่นี่</p>${rule}`; return; }
    // the most frequent faces; a proven face always comes first. One row each for 1, 2 and 3 dice.
    const ranked = s.faces.slice().sort((a, b) => b.proven - a.proven || b.count - a.count || a.face - b.face);
    const verdict = p ? `<b class="ok">เลข ${s.faces.filter((x) => x.proven).map((x) => x.face).join(', ')} ออกเกินปกติอย่างมีหลักฐาน</b> — ตรวจก่อนว่าโปรแกรมอ่านลูกเต๋าถูก`
      : s.n < s.minRounds ? `<b class="flag">ยังไม่มีหลักฐานว่าได้เปรียบ</b> — มี ${s.n} จาก ${s.minRounds} ตาที่ต้องใช้ตรวจ`
        : '<b class="flag">ไม่ได้เปรียบ — ออกบ่อยระดับนี้เป็นเรื่องดวง</b>';
    $('facePick').innerHTML = `
      <div class="fp">
        <div class="fp-head"><span class="muted">เลขที่ออกบ่อยสุดใน ${s.n} ตาที่ผ่านมา (${s.n * 3} ลูก, ปกติเลขละ 16.7%)</span><br>${verdict}</div>
        ${[1, 2, 3].map((k) => {
          const top = ranked.slice(0, k);
          return `<div class="fp-row"><span class="fp-k">${k} ลูก</span>
            <span class="fp-dice">${top.map((x) => `<span class="fp-die">${DIE(x.face, 46)}<b>เลข ${x.face}</b><span class="muted">${x.count} ลูก · ${pct(x.rate)}</span></span>`).join('')}</span>
            <span class="fp-p"><span class="muted">${k === 1 ? 'โอกาสออกตาต่อไป' : `โอกาสออกครบ ${k} เลขในตาเดียว`}</span><b>${pct(allShowP(top.map((x) => x.face)))}</b></span></div>`;
        }).join('')}
        <div class="fp-foot muted">ไม่ใช่คำทาย — ตัวเลขโอกาสคิดจากลูกเต๋ายุติธรรม ทุกเลขมีโอกาสออกตาต่อไป ${pct(pAny)} เท่ากัน ไม่ว่าในอดีตจะออกบ่อยแค่ไหน</div>
      </div>
      ${rule}
      ${soundLine()}
      <p class="muted">ถ้าลูกเต๋ายุติธรรม แทงเลขเดี่ยวเสียเฉลี่ย ${fairEv} ต่อเงินที่แทง ไม่ว่าเลือกเลขไหน (คิดที่อัตราจ่าย 1, 2, 3 เท่า เมื่อออก 1, 2, 3 ลูก)</p>`;
  }

  // The honest answer to "which number comes next": the same fixed odds every round.
  function renderNextNumbers() {
    const pAny = 1 - (5 / 6) ** 3; // a given face shows on at least one of the three dice
    const faces = [1, 2, 3, 4, 5, 6].map((n) => `<div class="tile" data-tip="เลข ${n} ออกอย่างน้อย 1 ลูก: ${pct(pAny)}\nตรง ๆ 1 ลูก ${pct(3 * (1 / 6) * (25 / 36))} · 2 ลูก ${pct(3 * (1 / 36) * (5 / 6))} · 3 ลูก ${pct(1 / 216)}">${DIE(n, 34)}<b>${pct(pAny)}</b><span class="muted">ออก ≥ 1 ลูก</span></div>`).join('');
    $('nextNumbers').innerHTML = `
      <div class="faces">${faces}</div>
      <div class="muted">ผลรวม 3 ลูกในตาต่อไป (% โอกาส) — เลขที่ออกบ่อยสุดคือ <b>10 และ 11</b> แต่ก็แค่ <b>${pct(C.SUM_P[10])}</b> ต่อตา (ไม่ออก ${pct(1 - C.SUM_P[10])})</div>
      ${sumOddsChart()}
      <div class="muted">ทุกเลขเท่าเดิมทุกตา — เลขที่ "ไม่ออกมานาน" ไม่ได้มีโอกาสมากขึ้น และเลขที่ "ออกบ่อย" ไม่ได้มีโอกาสมากขึ้น</div>`;
  }
  function sumOddsChart() {
    const W = 900, H = 130, padB = 20, padT = 16, bw = W / 16, max = C.SUM_P[10] * 1.15;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="โอกาสของผลรวมแต่ละค่า">`;
    s += `<line x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}" stroke="var(--axis)"/>`;
    for (let k = 3; k <= 18; k++) {
      const i = k - 3, p = C.SUM_P[k], cx = i * bw + bw / 2, mw = bw - 8;
      const top = padT + (H - padT - padB) * (1 - p / max), base = H - padB, r = Math.min(4, base - top);
      s += `<g data-tip="ผลรวม ${k}: ${pct(p)} (${Math.round(p * 216)} จาก 216 แบบ)"><rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/>`;
      s += `<path d="M${cx - mw / 2},${base} V${top + r} q0,-${r} ${r},-${r} H${cx + mw / 2 - r} q${r},0 ${r},${r} V${base} Z" fill="var(--series-1)"/>`;
      s += `<text class="val" x="${cx}" y="${top - 3}" text-anchor="middle">${(p * 100).toFixed(1)}</text>`;
      s += `<text x="${cx}" y="${H - 5}" text-anchor="middle">${k}</text></g>`;
    }
    return s + '</svg>';
  }

  function renderHistory() {
    $('histCount').textContent = `${history.length.toLocaleString()} ตา`;
    const last = history.slice(-80).reverse();
    $('history').innerHTML = last.length ? last.map(roundChip).join('') + (history.length > 80 ? `<span class="muted">… อีก ${history.length - 80} ตา</span>` : '')
      : '<span class="muted">ยังไม่มีข้อมูล</span>';
  }

  function verdict(p, n, minN) {
    if (n < minN) return `<span class="muted">ข้อมูลน้อย (ควรมี ≥ ${minN} ตา)</span>`;
    if (p < 0.01) return '<span class="flag">⚠ เบี่ยงจากลูกเต๋ายุติธรรมชัดเจน — เก็บเพิ่มเพื่อยืนยัน</span>';
    if (p < 0.05) return '<span>△ เบี่ยงเล็กน้อย — เกิดโดยบังเอิญได้บ่อย</span>';
    return '<span class="ok">✓ ปกติ ตามที่คาดจากลูกเต๋ายุติธรรม</span>';
  }

  // vertical bars, observed (series-1) with expected tick (text ink, dashed)
  function barChart(labels, observed, expected, opt) {
    const W = opt.width, H = 170, padL = 6, padB = 22, padT = 18;
    const max = Math.max(...observed, ...expected) * 1.12 || 1;
    const bw = (W - padL) / labels.length;
    const y = (v) => padT + (H - padT - padB) * (1 - v / max);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(opt.title)}">`;
    s += `<line x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}" stroke="var(--axis)"/>`;
    labels.forEach((lab, i) => {
      const x = padL + i * bw, mw = Math.max(4, bw - 6), cx = x + bw / 2;
      const top = y(observed[i]), base = H - padB;
      const hgt = Math.max(0, base - top);
      const r = Math.min(4, mw / 2, hgt);
      s += `<g data-tip="${esc(opt.tip(i))}"><rect x="${x}" y="${padT - 4}" width="${bw}" height="${H - padT}" fill="transparent"/>`;
      if (hgt > 0) s += `<path d="M${cx - mw / 2},${base} V${top + r} q0,-${r} ${r},-${r} H${cx + mw / 2 - r} q${r},0 ${r},${r} V${base} Z" fill="var(--series-1)"/>`;
      s += `<line x1="${cx - mw / 2 - 2}" x2="${cx + mw / 2 + 2}" y1="${y(expected[i])}" y2="${y(expected[i])}" stroke="var(--expected)" stroke-width="2" stroke-dasharray="3 2"/>`;
      if (opt.valueLabels) s += `<text class="val" x="${cx}" y="${top - 4}" text-anchor="middle">${opt.fmt(observed[i])}</text>`;
      s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${lab}</text></g>`;
    });
    return s + '</svg>';
  }
  const legend = '<div class="legend"><span><i style="background:var(--series-1)"></i>ที่เกิดจริง</span><span><i style="border-top:2px dashed var(--expected);height:0"></i>ค่าคาดหมายของลูกเต๋ายุติธรรม</span></div>';

  function renderStats() {
    const s = C.stats(history);
    if (!s.n) { $('statsOut').innerHTML = '<span class="muted">เพิ่มประวัติก่อน แล้วสถิติจะขึ้นที่นี่</span>'; return; }
    const sumLabels = [], sumObs = [], sumExp = [];
    for (let k = 3; k <= 18; k++) { sumLabels.push(k); sumObs.push(s.sums[k] / s.n); sumExp.push(C.SUM_P[k]); }
    const row = (name, obs, exp, p, v) => `<tr><td>${name}</td><td class="num">${obs}</td><td class="num">${exp}</td><td class="num">${p.toFixed(3)}</td><td>${v}</td></tr>`;
    $('statsOut').innerHTML = `
      <div class="charts">
        <div><div class="muted">แต้มแต่ละหน้า (${s.n * 3} ลูก)</div>
          ${barChart(['หน้า 1', 2, 3, 4, 5, 6], s.faces, Array(6).fill(s.expFace), { width: 300, title: 'จำนวนแต่ละหน้า', valueLabels: true, fmt: (v) => v, tip: (i) => `หน้า ${i + 1}: ${s.faces[i]} ครั้ง\nคาดหมาย ${s.expFace.toFixed(1)}` })}</div>
        <div><div class="muted">ผลรวม 3 ลูก (% ของตา)</div>
          ${barChart(sumLabels, sumObs, sumExp, { width: 520, title: 'การกระจายผลรวม', valueLabels: false, fmt: pct, tip: (i) => `ผลรวม ${i + 3}: ${s.sums[i + 3]} ตา (${pct(sumObs[i])})\nคาดหมาย ${pct(sumExp[i])}` })}</div>
      </div>
      ${legend}
      <table style="margin-top:12px">
        <tr><th>การทดสอบ</th><th class="num">ที่เกิดจริง</th><th class="num">ลูกเต๋ายุติธรรม</th><th class="num">p-value</th><th>สรุป</th></tr>
        ${row('ทุกหน้าออกเท่ากันไหม (chi-square)', 'χ² = ' + s.faceTest.chi2.toFixed(2), 'χ² ≈ 5', s.faceTest.p, verdict(s.faceTest.p, s.n, 30))}
        ${row('สัดส่วน "สูง"', `${s.hiTest.k}/${s.n} = ${pct(s.hiTest.rate)}`, '50.0%', s.hiTest.p, verdict(s.hiTest.p, s.n, 100))}
        ${row('สัดส่วน "ตอง"', `${s.tripleTest.k}/${s.n} = ${pct(s.tripleTest.rate)}`, '2.8%', s.tripleTest.p, verdict(s.tripleTest.p, s.n, 300))}
        ${row('ออกข้างเดิมซ้ำตาที่แล้ว (เค้าไพ่)', `${s.repeatTest.k}/${s.repeatTest.n} = ${pct(s.repeatTest.rate)}`, '50.0%', s.repeatTest.p, verdict(s.repeatTest.p, s.repeatTest.n, 100))}
      </table>
      <p class="muted">ออกข้างเดียวกันติดกันยาวสุด <b>${s.longest.len} ตา</b> (${s.longest.side === 'H' ? 'สูง' : 'ต่ำ'}) — ใน ${s.n} ตาของลูกเต๋ายุติธรรม ปกติจะยาวสุดราว ${Math.round(s.typicalLongest)} ตา จึง "ดูเหมือนมีเค้า" ได้โดยไม่มีความหมาย.
      ถ้าบรรทัด "ออกข้างเดิมซ้ำ" ปกติ แปลว่าสูตรตามเค้า/สวนเค้าไม่มีข้อได้เปรียบ. ทดสอบหลายแบบพร้อมกัน ราว 1 ใน 20 จะ "เบี่ยงเล็กน้อย" โดยบังเอิญ</p>`;
  }

  function sparkline(curve) {
    const W = 520, H = 120, pad = 6;
    if (curve.length < 2) return '';
    const mn = Math.min(0, ...curve), mx = Math.max(0, ...curve), span = mx - mn || 1;
    const x = (i) => pad + (W - 2 * pad) * i / (curve.length - 1);
    const y = (v) => pad + (H - 2 * pad) * (1 - (v - mn) / span);
    const pts = curve.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const last = curve[curve.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="กำไรขาดทุนสะสม">
      <line x1="${pad}" x2="${W - pad}" y1="${y(0)}" y2="${y(0)}" stroke="var(--axis)"/>
      <text x="${pad}" y="${y(0) - 4}">0</text>
      <polyline points="${pts}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="${x(curve.length - 1)}" cy="${y(last)}" r="4" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2" data-tip="ตาสุดท้าย: ${money(last)}"/>
    </svg>`;
  }

  let luckCache = { key: '', p: 0 };
  let mcCache = { key: '', res: null };
  function renderBacktest() {
    const auto = settings.strategy === 'best';
    const opts = { ...betOpts(), strategy: activeStrategy() };
    const activeName = C.STRATEGIES[opts.strategy].name;
    $('strategy').options[0].textContent = '★ ดีสุดในอดีต (อัตโนมัติ)' + (history.length ? ': ' + activeName : '');
    const th = C.theory(opts);
    const key = JSON.stringify(opts);
    if (mcCache.key !== key) mcCache = { key, res: C.monteCarlo(opts, 500, 1000) };
    const mc = mcCache.res;
    const real = history.length ? C.backtest(history, opts) : null;
    let luck = '';
    if (auto && real && real.bets && real.pnl > 0) {
      const lk = JSON.stringify([opts, history.length, real.pnl]);
      if (luckCache.key !== lk) luckCache = { key: lk, p: C.bestByLuck(real.pnl, history.length, opts, history.length <= 200 ? 1000 : 200) };
      luck = ` ลูกเต๋ายุติธรรม ${history.length} ตา สูตรที่ดีสุดได้กำไรเท่านี้หรือมากกว่า <b>${pct(luckCache.p, 0)}</b> ของครั้ง จากดวงล้วน ๆ`;
    }
    const kv = (pairs) => `<div class="kv">${pairs.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('')}</div>`;
    $('btOut').innerHTML = `
      <div><h3 style="margin:0 0 6px;font-size:14px">กับประวัติจริง (${history.length} ตา) — ${activeName}</h3>
        ${real && real.bets ? kv([
          ['จำนวนครั้งที่แทง', real.bets],
          ['ชนะ', `${real.wins} (${pct(real.winRate)})`],
          ['กำไร/ขาดทุน', `<b style="color:var(--${real.pnl < 0 ? 'bad' : 'good'})">${money(real.pnl)}</b> จากเงินลงรวม ${real.staked.toLocaleString()}`],
          ['ผลตอบแทนต่อเงินลง', pct(real.roi, 2)],
          ['ติดลบจากจุดสูงสุดมากสุด', real.maxDD.toLocaleString()],
          ['เงินแทงต่อตาสูงสุด', real.maxStake.toLocaleString()],
        ]) + sparkline(real.curve) : '<span class="muted">ยังไม่มีตาที่เข้าเงื่อนไขสูตร</span>'}
        ${real && real.bets && real.pnl > 0 ? `<p class="warn">${auto ? 'สูตรนี้ถูกเลือกเพราะเห็นผลแล้ว กำไรจึงดูดีเกินจริง.' : 'ได้กำไรในช่วงนี้ไม่ได้แปลว่าสูตรใช้ได้ — ดูผลจำลองระยะยาว'}${luck}</p>` : ''}
      </div>
      <div><h3 style="margin:0 0 6px;font-size:14px">จำลองลูกเต๋ายุติธรรม ${mc.sessions} ชุด × ${mc.rounds.toLocaleString()} ตา</h3>
        ${kv([
          ['ชนะเฉลี่ย', pct(mc.meanWinRate)],
          ['ผลตอบแทนต่อเงินลง', `<b style="color:var(--${mc.roi < 0 ? 'bad' : 'good'})">${pct(mc.roi, 2)}</b> (ทฤษฎี ${pct(th.ev, 2)})`],
          ['กำไร/ขาดทุนเฉลี่ยต่อชุด', money(Math.round(mc.meanPnl))],
          ['ชุดที่จบด้วยกำไร', pct(mc.profitable)],
          ['ดีสุด / กลาง / แย่สุด', `${money(mc.best)} / ${money(mc.median)} / ${money(mc.worst)}`],
          ['ติดลบจากจุดสูงสุดเฉลี่ย', Math.round(mc.meanMaxDD).toLocaleString()],
        ])}
        <p class="muted">ทุกสูตรจะลู่เข้าค่าตามทฤษฎีเมื่อเล่นนานพอ. การทบเงินไม่เปลี่ยนผลตอบแทนต่อเงินลง แค่ทำให้ "ชนะเล็กบ่อย แพ้ใหญ่นาน ๆ ครั้ง"</p>
      </div>`;
  }

  // ---------- auto-pick ----------
  const MIN_AUTO = 60;
  let wfMcCache = { key: '', res: null, pending: false };
  function renderAuto() {
    const opts = { money: settings.money, unit: +settings.unit, maxSteps: +settings.maxSteps, payout: +settings.payout, tripleKills: settings.tripleKills };
    const th = C.theory(opts);
    const n = history.length;
    const rank = C.rankStrategies(history, opts);
    const best = rank[0];
    const nextCell = (s) => {
      const side = C.nextBet(history, s);
      if (!side) return '<span class="muted">ไม่แทง</span>';
      return `<span class="chip"><span class="d">${C.topFacesForSide(history, side).map((n) => DIE(n, 18)).join('')}</span><span class="tag ${side}">${side === 'H' ? 'สูง' : 'ต่ำ'}</span></span>`;
    };
    const table = `<div class="table-wrap"><table>
      <tr><th>#</th><th>สูตร</th><th class="num">แทง</th><th class="num">ชนะ</th><th class="num">กำไร/ขาดทุน</th><th class="num">ต่อเงินลง</th><th>ตาต่อไปสูตรนี้แทง</th><th></th></tr>
      ${rank.map((r, i) => `<tr><td>${i + 1}</td><td>${r.name}${i === 0 && r.bets ? ' <b>★ ดีสุดในอดีต</b>' : ''}</td><td class="num">${r.bets}</td>
        <td class="num">${r.bets ? pct(r.winRate) : '–'}</td><td class="num">${r.bets ? money(r.pnl) : '–'}</td><td class="num">${r.bets ? pct(r.roi, 1) : '–'}</td><td>${nextCell(r.strategy)}</td>
        <td><button data-use="${r.strategy}">ทดสอบละเอียด</button></td></tr>`).join('')}
    </table></div>
    <p class="muted">สูตรแทงแค่สูง/ต่ำ ลูกเต๋าคือ 3 เลขที่ออกบ่อยสุดในตาที่ออกข้างนั้นจากประวัติ ไม่ใช่คำทายว่าจะออกชุดนี้ · ถ้าลูกเต๋ายุติธรรม ทุกสูตรมีโอกาสชนะตาต่อไป ${pct(th.pWin)} เท่ากัน ไม่ว่าในอดีตจะชนะกี่ %</p>`;
    if (n < MIN_AUTO) {
      $('autoOut').innerHTML = `<p class="warn">ต้องมีประวัติอย่างน้อย ${MIN_AUTO} ตาก่อน ระบบถึงจะเลือกสูตรได้ (ตอนนี้ ${n} ตา) — เปิด "อ่านอัตโนมัติ" ทิ้งไว้ระหว่างเล่น</p>${n ? table : ''}`;
      return;
    }
    // is the past winner better than chance? 6 systems were tried, so correct for that (Bonferroni)
    const { pAdj, real } = strategyProof(rank, th);
    const wf = C.walkForward(history, opts);
    const key = JSON.stringify(opts);
    if (wfMcCache.key !== key && !wfMcCache.pending) {
      wfMcCache = { key, res: null, pending: true };
      setTimeout(() => { wfMcCache = { key, res: C.monteCarloWalkForward(opts, 100, 1000), pending: false }; renderAuto(); }, 30);
    }
    const mc = wfMcCache.key === key ? wfMcCache.res : null;
    const pickName = C.STRATEGIES[best.strategy].name;
    const lastPicks = wf.picks.slice(-8).map((p) => `<span class="chip">ตา ${p.at + 1}–${Math.min(p.at + 20, n)}: ${C.STRATEGIES[p.strategy].name} <b>${money(p.pnl)}</b></span>`).join('');
    $('autoOut').innerHTML = `
      <div class="next" style="grid-template-columns: 1.2fr 1fr 1fr">
        <div class="tile"><span class="muted">สูตรที่ระบบเลือก (ดีสุดใน ${n} ตาที่ผ่านมา)</span><b style="font-size:20px">${pickName}</b>
          <span class="muted">ชนะ ${pct(best.winRate)} จาก ${best.bets} ครั้ง · ${money(best.pnl)}</span></div>
        <div class="tile"><span class="muted">ดีกว่าดวงจริงไหม</span><b style="font-size:20px" class="${real ? 'ok' : 'flag'}">${real ? 'มีหลักฐาน' : 'ไม่ — เป็นดวง'}</b>
          <span class="muted">p = ${pAdj.toFixed(3)} (ปรับแล้วเพราะลอง ${rank.length} สูตร)${best.bets < 200 ? ' · ต้องแทง ≥ 200 ครั้ง' : ''}</span></div>
        <div class="tile"><span class="muted">ให้ระบบเลือกใหม่ทุก 20 ตา แล้วเล่นตาที่ยังไม่เห็น</span><b style="font-size:20px;color:var(--${wf.pnl < 0 ? 'bad' : 'good'})">${wf.bets ? money(wf.pnl) : '–'}</b>
          <span class="muted">ชนะ ${pct(wf.winRate)} จาก ${wf.bets} ครั้ง · ${pct(wf.roi, 1)} ต่อเงินลง</span></div>
      </div>
      <p>${real
        ? `<b>สูตรนี้ชนะเกินดวงอย่างมีนัยสำคัญ</b> — แปลว่าเกมอาจไม่สุ่มจริง ให้ดูช่อง "เล่นตาที่ยังไม่เห็น" ว่ายังได้เปรียบต่อไหม ถ้าช่องนั้นติดลบ ข้อได้เปรียบหายไปแล้ว`
        : best.pnl > 0
          ? `สูตร "${pickName}" ได้กำไรในอดีตเพราะดวงในช่วงนั้น ไม่ใช่เพราะสูตรดี — ถ้าเล่นต่อ โอกาสชนะกลับไปที่ ${pct(th.pWin)} เหมือนทุกสูตร`
          : `ทุกสูตรขาดทุนในประวัติชุดนี้ — "${pickName}" แค่เสียน้อยสุด และไม่ได้แปลว่าจะเสียน้อยสุดต่อไป`}</p>
      <p class="muted">ระบบเลือกสูตรอัตโนมัติแบบเดียวกันนี้ บนลูกเต๋ายุติธรรม 100 ชุด × 1,000 ตา: ${mc ? `ชนะ ${pct(mc.winRate)}, <b>${pct(mc.roi, 2)}</b> ต่อเงินลง, จบกำไร ${pct(mc.profitable)} ของชุด` : 'กำลังคำนวณ…'}</p>
      ${lastPicks ? `<div class="muted">สูตรที่ระบบเลือกในแต่ละช่วง (ผลในช่วงที่ยังไม่เห็น):</div><div class="chips" style="margin:6px 0 12px">${lastPicks}</div>` : ''}
      ${table}`;
  }
  $('autoOut').addEventListener('click', (e) => {
    const b = e.target.closest('[data-use]'); if (!b) return;
    settings.strategy = b.dataset.use; $('strategy').value = settings.strategy; save(); renderFacePick(); renderBacktest();
    showTab('pTest');
    $('strategy').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // is the best system so far better than luck? 6 systems were tried, so correct for that (Bonferroni)
  function strategyProof(rank, th) {
    const best = rank[0];
    const pAdj = best.bets ? Math.min(1, C.binomTest(best.wins, best.bets, th.pWin).p * rank.length) : 1;
    return { best, pAdj, real: best.winRate > th.pWin && pAdj < 0.05 && best.bets >= 200 };
  }

  // ---------- the system's recommendation: one verdict from every check ----------
  const ADVICE_ROUNDS = 300, ADVICE_SOUND = 100;
  function renderAdvice() {
    const n = history.length, opts = betOpts(), th = C.theory(opts);
    const face = C.faceSignal(history);
    const strat = n >= MIN_AUTO ? strategyProof(C.rankStrategies(history, opts), th) : null;
    const snd = typeof soundPairs === 'undefined' ? null : soundResult();
    const checks = [
      { name: 'มีเลขที่ออกเกินดวงไหม', ready: n >= face.minRounds, hit: !!face.pick,
        yes: face.pick && `เลข ${face.faces.filter((x) => x.proven).map((x) => x.face).join(', ')} ออกเกินดวง`, need: `ต้องมี ${face.minRounds} ตา` },
      { name: 'มีสูตรที่ชนะเกินดวงไหม', ready: !!strat, hit: !!(strat && strat.real),
        yes: strat && `"${C.STRATEGIES[strat.best.strategy].name}" ชนะเกินดวง`, need: `ต้องมี ${MIN_AUTO} ตา` },
      { name: 'เสียงบอกผลได้ไหม', ready: !!snd, hit: soundLeaks(snd),
        yes: 'เสียงต่างกันตามผล', need: `ต้องจับคู่เสียง ${C.SOUND_MIN_ROUNDS} ตา` },
    ];
    const found = checks.filter((c) => c.hit);
    const head = found.length
      ? `<div class="adv-verdict hit"><b>พบความผิดปกติ ${found.length} จุด — ตรวจให้แน่ก่อน</b><span>ตรวจว่าโปรแกรมอ่านลูกเต๋าถูก แล้วเก็บข้อมูลชุดใหม่อีก 100 ตาเพื่อดูว่ายังผิดปกติอยู่ไหม ถ้าหายไป แปลว่าเป็นดวง</span></div>`
      : `<div class="adv-verdict"><b>ไม่แนะนำให้แทง</b><span>${n < ADVICE_ROUNDS ? 'ยังไม่พบข้อได้เปรียบ และข้อมูลยังน้อย — เก็บประวัติต่อโดยไม่ต้องแทง' : 'เก็บข้อมูลครบแล้ว ไม่พบข้อได้เปรียบ — เกมนี้สุ่มจริง ทุกสูตรเสียประมาณ ' + pct(-th.ev, 1) + ' ของเงินที่แทง'}</span></div>`;
    const row = (c) => `<li class="${c.hit ? 'hit' : c.ready ? 'clear' : 'wait'}"><span class="adv-ic">${c.hit ? '!' : c.ready ? '✓' : '…'}</span>
      <span>${c.name}</span><b>${c.hit ? c.yes : c.ready ? 'ไม่พบ' : 'รอข้อมูล — ' + c.need}</b></li>`;
    const bar = (label, v, goal) => `<div class="adv-prog"><span>${label}</span><div class="bar"><i style="--v:${Math.min(100, (v / goal) * 100).toFixed(0)}%"></i></div><b>${v.toLocaleString()} / ${goal}</b></div>`;
    $('advice').innerHTML = `${head}
      <div class="adv-grid">
        <ul class="adv-checks">${checks.map(row).join('')}</ul>
        <div class="adv-side">
          ${bar('ประวัติลูกเต๋า', n, ADVICE_ROUNDS)}
          ${bar('ตาที่จับคู่เสียงได้', typeof soundPairs === 'undefined' ? 0 : soundPairs.length, ADVICE_SOUND)}
          <div class="muted">เปิด "อ่านอัตโนมัติ" ทิ้งไว้ · เทียบกรอบเขียวกับลูกเต๋าจริงเป็นระยะ · ตัวเลขยิ่งมาก ผลยิ่งเชื่อได้</div>
        </div>
      </div>`;
  }

  function renderAll() { renderAdvice(); renderNext(); renderFacePick(); renderHistory(); renderStats(); renderAuto(); renderBacktest(); }

  // ---------- settings ----------
  $('strategy').innerHTML = '<option value="best">★ ดีสุดในอดีต (อัตโนมัติ)</option>' + Object.entries(C.STRATEGIES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
  ['strategy', 'money', 'unit', 'maxSteps', 'payout', 'tripleKills', 'axis', 'order', 'whiteTh'].forEach((id) => {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = !!settings[id]; else el.value = settings[id];
    el.addEventListener('change', () => {
      settings[id] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
      save();
      if (['axis', 'order', 'whiteTh'].includes(id)) { if (sel) readRegion(false); }
      else { renderNext(); renderFacePick(); renderBacktest(); if (id !== 'strategy') renderAuto(); }
    });
  });

  // ---------- sound listening ----------
  // Keeps one sound fingerprint per round (the loudest sound since the previous round) next to its result,
  // so the sound test can check whether the sound tells the side. Nothing is recorded or uploaded.
  const SKEY = 'dicestats.sound.v1', NB = 24;
  let soundPairs = JSON.parse(localStorage.getItem(SKEY) || '[]');
  const saveSound = () => localStorage.setItem(SKEY, JSON.stringify(soundPairs.slice(-3000)));
  let audio = null;
  function startListening(stream) {
    if (audio) { audio.ctx.close(); audio = null; }
    const track = stream.getAudioTracks()[0];
    if (!track) { renderSound(); return; }
    const ctx = new AudioContext();
    ctx.resume();
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0;
    const sp = ctx.createScriptProcessor(2048, 1, 1);
    const mute = ctx.createGain(); mute.gain.value = 0; // process without playing the sound twice
    src.connect(an); src.connect(sp); sp.connect(mute); mute.connect(ctx.destination);
    const spec = new Float32Array(an.frequencyBinCount), binHz = ctx.sampleRate / an.fftSize;
    const edges = Array.from({ length: NB + 1 }, (_, i) => 100 * 120 ** (i / NB)); // 100 Hz – 12 kHz, log spaced
    const bandOf = Array.from(spec, (_, b) => edges.findIndex((e, i) => i < NB && b * binHz >= e && b * binHz < edges[i + 1]));
    audio = { ctx, level: -100, floor: -60, events: [], cur: null };
    sp.onaudioprocess = (e) => {
      const x = e.inputBuffer.getChannelData(0);
      let s = 0;
      for (let i = 0; i < x.length; i++) s += x[i] * x[i];
      const lv = 10 * Math.log10(s / x.length + 1e-12);
      audio.level = lv;
      audio.floor = Math.max(-70, lv < audio.floor ? lv : audio.floor + 0.02);
      if (!audio.cur && lv > audio.floor + 12) audio.cur = { t: Date.now(), energy: 0, blocks: 0, used: 0, bands: new Float64Array(NB), quiet: 0 };
      const c = audio.cur;
      if (!c) return;
      c.energy += s; c.blocks++;
      if (c.used < 24) { // fingerprint the first second of the sound
        an.getFloatFrequencyData(spec);
        for (let b = 0; b < spec.length; b++) if (bandOf[b] >= 0) c.bands[bandOf[b]] += 10 ** (spec[b] / 10);
        c.used++;
      }
      c.quiet = lv < audio.floor + 6 ? c.quiet + 1 : 0;
      if (c.quiet >= 5 || c.blocks > 400) {
        if (c.blocks >= 3) { audio.events = audio.events.concat(c).slice(-50); renderFacePick(); }
        audio.cur = null;
      }
    };
    track.addEventListener('ended', () => { ctx.close(); audio = null; renderSound(); });
    renderSound();
  }
  // shape of the spectrum (24 bands, mean removed) + loudness + length
  function soundFeature(ev) {
    const db = Array.from(ev.bands, (v) => 10 * Math.log10(v / ev.used + 1e-12));
    const m = db.reduce((a, b) => a + b, 0) / NB;
    return db.map((v) => +(v - m).toFixed(2)).concat(+(10 * Math.log10(ev.energy / ev.blocks / 2048 + 1e-12)).toFixed(2), +Math.log2(ev.blocks).toFixed(3));
  }
  function soundResult() {
    const n = soundPairs.length;
    if (n < C.SOUND_MIN_ROUNDS) return null;
    if (soundCache.n !== n) soundCache = { n, res: C.soundTest(soundPairs) };
    return soundCache.res;
  }
  // a sound proves useful only when the shuffle test says it beats luck
  const soundLeaks = (t) => t && t.p < 0.01 && t.acc > t.base;
  function pairSound(rs) {
    if (!audio || !rs.length) return;
    const recent = audio.events.filter((e) => e.t > Date.now() - 60000);
    audio.events = [];
    if (rs.length !== 1 || !recent.length) return; // several rounds at once: cannot tell which sound is whose
    const ev = recent.reduce((a, b) => (b.energy > a.energy ? b : a));
    const r = rs[0];
    soundPairs.push({ f: soundFeature(ev), side: C.sideOf(r), sum: C.sumOf(r), at: Date.now() });
    saveSound(); renderSound(); renderFacePick(); renderAdvice();
  }
  let soundCache = { n: -1, res: null };
  function renderSound() {
    const n = soundPairs.length;
    const live = audio
      ? `<span class="tag H">กำลังฟังเสียง</span> <span class="meter"><i id="soundMeter"></i></span> <span class="muted">เสียงที่รอจับคู่ ${audio.events.length}</span>`
      : '<span class="tag T">ยังไม่ได้ฟังเสียง</span> <span class="muted">กดแชร์หน้าจอเกม → เลือกแท็บ Chrome ของเกม → ติ๊ก "แชร์เสียงในแท็บด้วย"</span>';
    $('soundLive').innerHTML = `<div class="row" style="margin-top:0">${live}</div>
      <p class="muted">ต้องเปิด "อ่านอัตโนมัติ" ด้วย ระบบจับคู่เสียงที่ดังสุดกับตาที่อ่านได้ทีละตา · วางหน้านี้ไว้ในหน้าต่างที่มองเห็น ไม่ซ่อนหลังแท็บอื่น ไม่เช่นนั้นเบราว์เซอร์จะชะลอการอ่าน · ไม่มีการอัดหรือส่งเสียงไปที่ไหน เก็บแค่ลายความถี่ในเบราว์เซอร์นี้</p>`;
    if (n < C.SOUND_MIN_ROUNDS) { $('soundOut').innerHTML = `<div class="warn">จับคู่เสียงได้ ${n} ตา — ต้องมีอย่างน้อย ${C.SOUND_MIN_ROUNDS} ตาถึงจะเริ่มทดสอบ (ยิ่งมาก ยิ่งเชื่อได้ แนะนำ 100–200 ตา)</div>`; return; }
    const t = soundResult();
    const leak = soundLeaks(t);
    $('soundOut').innerHTML = `
      <div class="next" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="tile"><span class="muted">เสียงแต่ละตาเหมือนกันแค่ไหน</span><b>${pct(Math.max(0, t.sameness), 0)}</b><span class="muted">${t.sameness > 0.95 ? 'แทบเป็นเสียงเดียวกันทุกตา' : 'เสียงต่างกันบ้าง'}</span></div>
        <div class="tile"><span class="muted">ใช้เสียงทายสูง/ต่ำ (ตาที่ยังไม่เห็น)</span><b>${pct(t.acc)}</b><span class="muted">ทายข้างที่ออกบ่อยกว่าทุกตาได้ ${pct(t.base)}</span></div>
        <div class="tile"><span class="muted">เสียงบอกผลได้จริงไหม</span><b class="${leak ? 'ok' : 'flag'}">${leak ? 'มีหลักฐาน' : 'ไม่ — เสียงไม่บอกผล'}</b><span class="muted">p = ${t.p.toFixed(3)} จากการสลับผล ${t.perms} รอบ${n < 100 ? ` · มี ${n} ตา ยังน้อย` : ''}</span></div>
      </div>
      <p>${leak ? '<b>เสียงของตาที่ออกสูงกับต่ำต่างกันเกินดวง</b> — ทดสอบซ้ำกับข้อมูลชุดใหม่ก่อนเชื่อ เพราะอาจมาจากเสียงอื่นที่เกิดหลังรู้ผล เช่น เสียงประกาศผล'
        : `ทายจากเสียงได้ ${pct(t.acc)} ซึ่งไม่ต่างจากการเดา — เสียงไม่มีข้อมูลเกี่ยวกับผล`}</p>
      ${soundChart(t.profiles)}`;
  }
  function soundChart(pr) {
    if (!pr.H.length || !pr.L.length) return '';
    const W = 900, H = 160, pad = 28, all = pr.H.slice(0, NB).concat(pr.L.slice(0, NB));
    const mn = Math.min(...all) - 1, mx = Math.max(...all) + 1;
    const x = (i) => pad + (W - 2 * pad) * i / (NB - 1), y = (v) => 10 + (H - 40) * (1 - (v - mn) / (mx - mn));
    const line = (p, c) => `<polyline points="${p.slice(0, NB).map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`;
    const lab = [0, 6, 12, 18, 23].map((i) => `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${Math.round(100 * 120 ** (i / NB) / 100) / 10} kHz</text>`).join('');
    return `<div class="muted" style="margin-top:12px">ลายเสียงเฉลี่ย: ตาที่ออกสูง เทียบกับตาที่ออกต่ำ (ถ้าเส้นทับกัน แปลว่าเสียงเหมือนกัน)</div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="ลายเสียงเฉลี่ยตามความถี่">${line(pr.L, 'var(--series-2)')}${line(pr.H, 'var(--series-1)')}${lab}</svg>
      <div class="legend"><span><i style="background:var(--series-1)"></i>ตาที่ออกสูง</span><span><i style="background:var(--series-2)"></i>ตาที่ออกต่ำ</span></div>`;
  }
  setInterval(() => {
    const m = $('soundMeter');
    if (m && audio) m.style.width = Math.max(0, Math.min(100, (audio.level + 70) * 1.6)) + '%';
  }, 150);
  $('btnSoundClear').onclick = () => { if (soundPairs.length && confirm(`ล้างข้อมูลเสียง ${soundPairs.length} ตา?`)) { soundPairs = []; saveSound(); renderSound(); } };
  renderSound();

  // inside the gold trading system (served at /dice/) offer the way back
  if (location.pathname.startsWith('/dice')) $('backGold').hidden = false;

  // ---------- tabs ----------
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const showTab = (id) => {
    tabs.forEach((t) => { const on = t.dataset.tab === id; t.setAttribute('aria-selected', on); $(t.dataset.tab).hidden = !on; });
    localStorage.setItem('dicestats.tab', id);
  };
  tabs.forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
  showTab(localStorage.getItem('dicestats.tab') && $(localStorage.getItem('dicestats.tab')) ? localStorage.getItem('dicestats.tab') : 'pOdds');

  renderAll();
})();
