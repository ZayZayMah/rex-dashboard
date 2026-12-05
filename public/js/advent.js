'use strict';
/* Rex Advent calendar. A live, brushable tree: every branch is a sprite on its own spring, so mouse or touch moves it and it swings back.
   The doors hang on the branches and move with them. One door per person per day; the Worker decides every prize (website and Discord share it). */
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('advent');
  if (REX.blocked) return;
  if (!me) return app.replaceChildren(stateScreen('Log in to open your doors', 'The Advent calendar is tied to your Discord account, so the website and the Rex message in Discord never give you a duplicate prize.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wrap = h('div', { class: 'wrap adv' });
  app.replaceChildren(wrap);
  let S = null, busy = false, picked = null;
  const guard = async (fn) => { try { return await fn(); } catch (e) { toast(e.message || 'Something went wrong', 'bad'); return null; } };
  const TIERCOL = { common: ['#78aac8', '#bcd6e6'], uncommon: ['#6ed28c', '#c5f2d2'], rare: ['#5a96ff', '#b8d2ff'], epic: ['#be78ff', '#e3c4ff'], legendary: ['#ffbe46', '#fff0b8', '#ff8a3c'], mythic: ['#ff6e96', '#ffd75a', '#6ee7ff', '#a88bff', '#7dffa8'] };
  const tierBadge = (t) => h('span', { class: 'adv-tier ' + t }, t[0].toUpperCase() + t.slice(1));
  const left = (t) => { const s = Math.max(0, t - Math.floor(Date.now() / 1000)); return Math.floor(s / 3600) + 'h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + 'm ' + String(s % 60).padStart(2, '0') + 's'; };

  /* ------------------------------------------------------------------ the tree */
  const DW = 900, DH = 780, TIERS = 7, ROWS = [1, 2, 3, 4, 5, 5, 5];
  const ORDER = [24, 9, 17, 3, 20, 12, 15, 6, 22, 11, 19, 8, 14, 4, 2, 23, 13, 5, 18, 10, 16, 7, 21, 1, 25];
  const rng = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const CX = 450, TOP = DH * .06, BASE = DH * .90, HEIGHT = BASE - TOP, MAXW = HEIGHT * .40, TLEN = HEIGHT * .93 / TIERS;
  const tiers = Array.from({ length: TIERS }, (_, i) => ({ i, y0: TOP + HEIGHT * .04 + i * TLEN * .82, tl: TLEN * 1.28, w: MAXW * (.30 + .70 * (i + 1) / TIERS), angL: 0, angR: 0, vL: 0, vR: 0, ph: i * 1.7 }));
  const slots = [];
  ROWS.forEach((n, ri) => { const y = TOP + HEIGHT * (.16 + ri * .108), hw = MAXW * (.20 + .80 * (y - TOP) / (HEIGHT * .95)) * .72; for (let k = 0; k < n; k++) slots.push({ x: n === 1 ? CX : CX + (k / (n - 1) - .5) * 2 * hw * Math.min(1, .35 + n * .13), y }); });
  slots.forEach((s, i) => { s.day = ORDER[i]; let t = 0; tiers.forEach((tr) => { if (s.y >= tr.y0) t = tr.i; }); s.tier = t; });
  const lights = [];
  { const r = rng(9); tiers.forEach((tr) => { for (let g = 0; g < 2; g++) { const yy = tr.y0 + tr.tl * (.45 + g * .3), hw = tr.w * (.22 + .78 * Math.min(1, (yy - tr.y0) / tr.tl)) * .9; for (let k = 1; k < 22; k += 2) { const u = k / 22; lights.push({ x: CX - hw + u * 2 * hw, y: yy + Math.sin(u * Math.PI) * tr.tl * .10 + Math.sin(u * Math.PI * 3) * tr.tl * .02, c: ['#ffd66e', '#ff6e6e', '#82e1ff', '#fffbe6', '#96ffaa'][Math.floor(r() * 5)], p: r() * 6.28, tier: tr.i }); } } }); }

  const stage = h('div', { class: 'adv-stage' });
  const cv = h('canvas', { class: 'adv-cv', 'aria-label': 'Advent tree. Move your mouse or finger over it to brush the branches.' });
  const doorLayer = h('div', { class: 'adv-doorlayer' });
  stage.append(cv, doorLayer);
  const fx = h('canvas', { class: 'adv-fx' });
  document.body.append(fx);
  let scale = 1, dpr = 1, sprites = [], glows = {}, flakes = [], t0 = performance.now(), pointer = { x: -999, y: -999, vx: 0, vy: 0, on: false }, boost = 0, shake = 0;

  function makeSprites() {
    sprites = tiers.map((tr) => {
      const pad = 40, W = Math.ceil((tr.w * 2 + pad) * scale * dpr), Hh = Math.ceil((tr.tl + pad) * scale * dpr);
      const c = document.createElement('canvas'); c.width = W; c.height = Hh; const g = c.getContext('2d'); g.scale(scale * dpr, scale * dpr); g.translate(tr.w + pad / 2, pad / 4);
      const r = rng(31 + tr.i * 7), w = tr.w, tl = tr.tl;
      const hw = (y) => w * (.22 + .78 * Math.min(1, Math.max(0, y / tl)));
      g.fillStyle = '#092a1a'; g.beginPath(); g.moveTo(0, -tl * .06);
      for (let k = 0; k <= 40; k++) { const u = k / 40; g.lineTo(-w + u * 2 * w, tl - Math.abs(Math.sin(u * Math.PI * 7)) * tl * .10); } g.closePath(); g.fill();
      g.lineCap = 'round'; const n = 1500 + tr.i * 420;
      for (let k = 0; k < n; k++) {
        const y = Math.pow(r(), .8) * tl, hh = hw(y), x = (r() * 2 - 1) * hh, edge = Math.abs(x) / Math.max(hh, 1), L = tl * (.07 + r() * .09) * (.8 + edge * .6), side = x >= 0 ? 1 : -1;
        const lit = Math.max(0, Math.min(1, (1 - y / tl) * .5 + (x < 0 ? .35 : 0) + r() * .5)) * (.55 + .45 * edge);
        g.strokeStyle = `rgb(${14 + 60 * lit | 0},${70 + 108 * lit | 0},${40 + 60 * lit | 0})`; g.lineWidth = Math.max(1.4, tl * .018);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + side * L * (.2 + r() * .5), y + L * (.6 + r() * .4)); g.stroke();
      }
      for (let k = 0; k < 50 + tr.i * 10; k++) {
        const u = r(), x = -w * .97 + u * 2 * w * .97, y = tl - Math.abs(Math.sin(u * Math.PI * 7)) * tl * .10 - tl * .02, side = x >= 0 ? 1 : -1;
        for (let q = 0; q < 6; q++) { const a = (90 + side * (5 + r() * 50)) * Math.PI / 180, L = tl * (.10 + r() * .12), m = r(); g.strokeStyle = `rgb(${18 + 74 * m | 0},${88 + 102 * m | 0},${48 + 64 * m | 0})`; g.lineWidth = Math.max(1.4, tl * .02); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L * side * -1 * -1, y + Math.abs(Math.sin(a)) * L); g.stroke(); }
      }
      g.fillStyle = 'rgba(240,248,252,.92)';
      for (let k = 0; k < 14 + tr.i * 4; k++) { const u = r(), x = -w + u * 2 * w, y = tl * (.55 + r() * .43) - Math.abs(Math.sin(u * Math.PI * 7)) * tl * .10, rr = tl * (.018 + r() * .018); g.beginPath(); g.ellipse(x, y, rr * 1.6, rr, 0, 0, 6.3); g.fill(); }
      const bc = ['#d6283c', '#e6b446', '#4696e6', '#f0f0f5', '#be78f0'];
      for (let k = 0; k < 4; k++) { const y = tl * (.55 + r() * .4), hh = hw(y), x = (r() * 2 - 1) * hh * .85, rad = HEIGHT * (.009 + r() * .005); g.fillStyle = bc[Math.floor(r() * 5)]; g.beginPath(); g.arc(x, y, rad, 0, 6.3); g.fill(); g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(x - rad * .3, y - rad * .35, rad * .3, 0, 6.3); g.fill(); }
      return { c, pad, W, Hh };
    });
    ['#ffd66e', '#ff6e6e', '#82e1ff', '#fffbe6', '#96ffaa'].forEach((col) => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'), gr = g.createRadialGradient(24, 24, 1, 24, 24, 24); gr.addColorStop(0, col); gr.addColorStop(.25, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 48, 48); glows[col] = c; });
  }

  function resize() {
    const w = Math.min(stage.parentElement ? stage.parentElement.clientWidth : 760, 780) || 760;
    dpr = Math.min(devicePixelRatio || 1, 2); scale = w / DW;
    stage.style.height = (DH * scale) + 'px'; stage.style.maxWidth = w + 'px';
    cv.width = Math.round(DW * scale * dpr); cv.height = Math.round(DH * scale * dpr); cv.style.width = '100%'; cv.style.height = '100%';
    fx.width = innerWidth; fx.height = innerHeight;
    makeSprites();
    flakes = Array.from({ length: reduced ? 25 : 90 }, () => ({ x: Math.random() * DW, y: Math.random() * DH, s: .6 + Math.random() * 2, v: .25 + Math.random() * .8, d: Math.random() * 6 }));
  }

  const ctx = cv.getContext('2d');
  function rot(tr, x, y) { const a = x < CX ? tr.angL : tr.angR, px = CX, py = tr.y0 + tr.tl * .08, dx = x - px, dy = y - py, c = Math.cos(a), s = Math.sin(a); return [px + dx * c - dy * s, py + dx * s + dy * c, a]; }

  function frame(now) {
    const t = (now - t0) / 1000;
    const dt = Math.min(2, (now - (frame.last || now)) / 16.7); frame.last = now;
    // springs
    tiers.forEach((tr) => {
      const amb = reduced ? 0 : Math.sin(t * .7 + tr.ph) * .006;
      for (const side of ['L', 'R']) {
        const cxh = CX + (side === 'L' ? -1 : 1) * tr.w * .5, cyh = tr.y0 + tr.tl * .55;
        if (pointer.on) { const d = Math.hypot(pointer.x - cxh, pointer.y - cyh), R = tr.w * .85 + 40; if (d < R) { const f = (1 - d / R) ** 1.5; tr['v' + side] += -pointer.vx * f * .0016 * dt + (side === 'L' ? -1 : 1) * Math.abs(pointer.vy) * f * .0004 * dt; } }
        tr['v' + side] += (-.05 * (tr['ang' + side] - amb) - .045 * tr['v' + side]) * dt;
        tr['ang' + side] = Math.max(-.2, Math.min(.2, tr['ang' + side] + tr['v' + side] * dt));
      }
    });
    pointer.vx *= .6; pointer.vy *= .6;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0); ctx.clearRect(0, 0, DW, DH);
    // ground
    ctx.fillStyle = '#dfe9ee'; ctx.beginPath(); ctx.moveTo(0, DH); for (let x = 0; x <= DW; x += 20) ctx.lineTo(x, DH * .88 + Math.sin(x / DW * 6 + .6) * DH * .012); ctx.lineTo(DW, DH); ctx.fill();
    ctx.fillStyle = 'rgba(160,185,200,.35)'; ctx.beginPath(); ctx.ellipse(CX, BASE + 8, MAXW * .9, 16, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#3e2816'; ctx.fillRect(CX - HEIGHT * .04, BASE - HEIGHT * .10, HEIGHT * .08, HEIGHT * .12);
    ctx.fillStyle = '#62401f'; ctx.fillRect(CX - HEIGHT * .016, BASE - HEIGHT * .10, HEIGHT * .035, HEIGHT * .12);
    // tiers bottom to top, each half on its own spring
    for (let i = TIERS - 1; i >= 0; i--) {
      const tr = tiers[i], sp = sprites[i]; if (!sp) continue;
      const wpx = sp.W / (scale * dpr), hpx = sp.Hh / (scale * dpr);
      for (const side of ['L', 'R']) {
        const a = tr['ang' + side]; ctx.save(); ctx.translate(CX, tr.y0 + tr.tl * .08); ctx.rotate(a); ctx.translate(-CX, -(tr.y0 + tr.tl * .08));
        ctx.beginPath(); if (side === 'L') ctx.rect(0, -50, CX + 6, DH + 100); else ctx.rect(CX - 6, -50, DW, DH + 100); ctx.clip();
        ctx.drawImage(sp.c, CX - tr.w - sp.pad / 2, tr.y0 - sp.pad / 4, wpx, hpx);
        ctx.restore();
      }
    }
    // lights
    ctx.globalCompositeOperation = 'lighter';
    const gold = boost > now;
    lights.forEach((l, i) => { const tr = tiers[l.tier], [x, y] = rot(tr, l.x, l.y), tw = .5 + .5 * Math.sin(t * 2.6 + l.p), a = gold ? .95 : .35 + .65 * tw, s = 7 + (gold ? 7 : 4) * tw; ctx.globalAlpha = a; ctx.drawImage(glows[gold ? '#ffd66e' : l.c], x - s, y - s, s * 2, s * 2); });
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // star
    { const tr = tiers[0], [sx, sy] = rot(tr, CX, TOP + 4), p = 1 + .08 * Math.sin(t * 3); ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, 70 * p * (gold ? 1.6 : 1)); g.addColorStop(0, 'rgba(255,214,110,.7)'); g.addColorStop(1, 'rgba(255,214,110,0)'); ctx.fillStyle = g; ctx.fillRect(sx - 90, sy - 90, 180, 180); ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffcd50'; ctx.beginPath(); for (let q = 0; q < 10; q++) { const an = (-90 + q * 36) * Math.PI / 180, rr = (q % 2 ? 11 : 26) * p; ctx.lineTo(sx + rr * Math.cos(an), sy + rr * Math.sin(an)); } ctx.closePath(); ctx.fill(); ctx.fillStyle = '#fff0aa'; ctx.beginPath(); for (let q = 0; q < 10; q++) { const an = (-90 + q * 36) * Math.PI / 180, rr = (q % 2 ? 6 : 14) * p; ctx.lineTo(sx + rr * Math.cos(an), sy + rr * Math.sin(an)); } ctx.closePath(); ctx.fill(); }
    // snow
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    flakes.forEach((f) => { if (!reduced) { f.y += f.v * dt; f.x += Math.sin(t + f.d) * .25 * dt + (pointer.on && Math.abs(pointer.x - f.x) < 60 && Math.abs(pointer.y - f.y) < 60 ? pointer.vx * .08 : 0); } if (f.y > DH) { f.y = -4; f.x = Math.random() * DW; } ctx.globalAlpha = .5 + f.s / 5; ctx.beginPath(); ctx.arc(f.x, f.y, f.s, 0, 6.3); ctx.fill(); });
    ctx.globalAlpha = 1;
    // doors move with their branch
    doorEls.forEach((el, i) => { const s = slots[i], tr = tiers[s.tier], [x, y, a] = rot(tr, s.x, s.y); el.style.transform = `translate(${(x - s.x) * scale}px,${(y - s.y) * scale}px) rotate(${a * 57}deg)`; });
    if (shake > now) stage.style.transform = `translate(${(Math.random() - .5) * 8}px,${(Math.random() - .5) * 8}px)`; else if (stage.style.transform) stage.style.transform = '';
    drawFx(dt);
    requestAnimationFrame(frame);
  }

  const toDesign = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]; };
  let lastP = null;
  stage.addEventListener('pointermove', (e) => { const [x, y] = toDesign(e); if (lastP) { pointer.vx = (x - lastP[0]); pointer.vy = (y - lastP[1]); } lastP = [x, y]; pointer.x = x; pointer.y = y; pointer.on = true; });
  stage.addEventListener('pointerleave', () => { pointer.on = false; lastP = null; });
  stage.addEventListener('pointerdown', () => { pointer.on = true; });

  /* ------------------------------------------------------------------ doors */
  const doorEls = slots.map((s) => { const b = h('button', { type: 'button', class: 'adv-box', 'data-day': s.day }, h('span', { class: 'n' }, String(s.day))); doorLayer.append(b); b.addEventListener('click', () => doorClick(s.day, b)); return b; });
  function layoutDoors() {
    const st = S && S.state ? S.state.day : 0;
    doorEls.forEach((el, i) => {
      const s = slots[i], d = s.day, c = S && S.claims[d], size = 46 * scale;
      el.style.left = (s.x * scale - size / 2) + 'px'; el.style.top = (s.y * scale - size / 2) + 'px'; el.style.width = el.style.height = size + 'px'; el.style.fontSize = (19 * scale) + 'px';
      el.className = 'adv-box' + (c ? ' open' : '') + (d === st && !c ? ' today' : '') + (d > st ? ' future' : '') + (d < st && !c ? ' missed' : '') + (c ? ' t-' + c.prize.tier : '');
      el.replaceChildren(c ? h('img', { src: c.prize.img, alt: '', draggable: 'false' }) : null, h('span', { class: 'n' }, String(d)));
      el.title = c ? c.prize.name : d === st ? 'Open today\'s door!' : d > st ? 'Not open yet' : 'This door has passed';
    });
  }
  function doorClick(day, el) {
    const st = S.state.day, c = S.claims[day];
    if (c) { picked = c; panel(); return reveal(c, false); }
    if (day === st) return claimNow(el);
    el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope');
    toast(day > st ? 'Door ' + day + ' opens on day ' + day + '. Come back then!' : 'Door ' + day + ' has passed', 'info');
  }

  /* ------------------------------------------------------------------ effects */
  const fxc = fx.getContext('2d'); let parts = [];
  function burst(x, y, cols, n, power, grav = .12) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = (.3 + Math.random()) * power; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * .3, g: grav, c: cols[i % cols.length], s: 2 + Math.random() * 4, l: 1, d: .008 + Math.random() * .012, r: Math.random() * 6, vr: (Math.random() - .5) * .3, sq: Math.random() < .5 }); } }
  function rain(cols, n) { for (let i = 0; i < n; i++) parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * 300, vx: (Math.random() - .5) * 2, vy: 2 + Math.random() * 3, g: .02, c: cols[i % cols.length], s: 4 + Math.random() * 6, l: 1, d: .004, r: Math.random() * 6, vr: (Math.random() - .5) * .3, sq: true }); }
  function drawFx(dt) { fxc.clearRect(0, 0, fx.width, fx.height); parts = parts.filter((p) => p.l > 0 && p.y < fx.height + 30); parts.forEach((p) => { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr; p.l -= p.d * dt; fxc.globalAlpha = Math.max(0, Math.min(1, p.l * 1.5)); fxc.fillStyle = p.c; if (p.sq) { fxc.save(); fxc.translate(p.x, p.y); fxc.rotate(p.r); fxc.fillRect(-p.s, -p.s * .5, p.s * 2, p.s); fxc.restore(); } else { fxc.beginPath(); fxc.arc(p.x, p.y, p.s * .6, 0, 6.3); fxc.fill(); } }); fxc.globalAlpha = 1; }
  function celebrate(tier, x, y) {
    const cols = TIERCOL[tier] || TIERCOL.common;
    const plan = { common: [30, 5, 0], uncommon: [60, 7, 0], rare: [110, 9, 1], epic: [170, 11, 2], legendary: [320, 15, 4], mythic: [600, 18, 8] }[tier] || [30, 5, 0];
    if (reduced) return;
    burst(x, y, cols, plan[0], plan[1]);
    for (let k = 0; k < plan[2]; k++) setTimeout(() => burst(innerWidth * (.15 + Math.random() * .7), innerHeight * (.15 + Math.random() * .4), cols, 90, 9, .08), 260 * (k + 1));
    if (tier === 'epic' || tier === 'legendary' || tier === 'mythic') rain(cols, tier === 'epic' ? 60 : 160);
    if (tier === 'legendary' || tier === 'mythic') { boost = performance.now() + (tier === 'mythic' ? 9000 : 5000); shake = performance.now() + 650; }
  }

  /* ------------------------------------------------------------------ claiming + reveal */
  async function claimNow(el) {
    if (busy) return; busy = true;
    el && el.classList.add('opening');
    const r = await guard(() => api('/api/advent/claim', { method: 'POST', body: {} }));
    busy = false; el && el.classList.remove('opening');
    if (!r) return;
    await load();
    picked = S.claims[r.claim.day] || r.claim;
    reveal(picked, !r.already);
  }

  function reveal(c, fresh) {
    const p = c.prize, hi = p.tier === 'legendary' || p.tier === 'mythic';
    const ov = h('div', { class: 'adv-rv ' + p.tier + (hi ? ' hi' : ''), role: 'dialog', 'aria-label': 'Your prize' });
    const close = () => { ov.classList.add('out'); setTimeout(() => ov.remove(), 250); };
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    const box = h('div', { class: 'adv-rvcard' },
      hi ? h('div', { class: 'adv-rays' }) : null,
      h('div', { class: 'adv-rvin' },
        h('div', { class: 'adv-rvkick' }, fresh ? (p.tier === 'mythic' ? '✨ JACKPOT ✨' : p.tier === 'legendary' ? '🌟 LEGENDARY! 🌟' : p.tier === 'epic' ? 'Epic find!' : 'You opened door ' + c.day) : 'Door ' + c.day),
        h('div', { class: 'adv-flip' }, h('img', { src: p.img, alt: p.name })),
        tierBadge(p.tier), h('h2', {}, p.name), h('p', { class: 'muted' }, p.desc),
        h('div', { class: 'adv-rvact' }, c.state === 'pending' ? serverPick(c, close) : null,
          fresh ? h('p', { class: 'small muted' }, 'Rex also sent the details to your Discord DMs. Come back tomorrow for the next door!') : null,
          h('button', { class: 'btn ghost', type: 'button', onclick: close }, 'Close'))));
    ov.append(box); document.body.append(ov);
    if (fresh) { const r = box.getBoundingClientRect(); celebrate(p.tier, r.left + r.width / 2, r.top + r.height / 2); }
  }

  function serverPick(c, close) {
    const box = h('div', { class: 'stack', style: 'width:100%' });
    const sel = h('select', {}, h('option', { value: '' }, 'Loading your servers...'));
    box.append(h('p', { class: 'small' }, 'Pick which server gets this prize:'), sel);
    guard(() => api('/api/advent/servers?day=' + c.day)).then((r) => { const list = (r && r.servers) || []; sel.replaceChildren(h('option', { value: '' }, list.length ? 'Choose a server' : 'No servers available'), ...list.map((g) => h('option', { value: g.id }, g.name))); });
    box.append(h('div', { class: 'row-b' },
      h('button', { class: 'btn', type: 'button', onclick: async () => { if (!sel.value) return toast('Choose a server first', 'bad'); const r = await guard(() => api('/api/advent/apply', { method: 'POST', body: { day: c.day, gid: sel.value } })); if (r) { toast('Applying...', 'ok'); close(); setTimeout(load, 2500); load(); } } }, 'Give it to this server'),
      h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await guard(() => api('/api/advent/exchange', { method: 'POST', body: { day: c.day } })); if (r) { toast(r.message, 'ok'); close(); load(); } } }, 'Swap for a profile tag')));
    return box;
  }

  function oddsModal() {
    const o = S.odds;
    const ov = h('div', { class: 'adv-rv what', role: 'dialog' });
    const close = () => ov.remove();
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    ov.append(h('div', { class: 'adv-what' }, h('div', { class: 'row-b', style: 'justify-content:space-between' }, h('h2', { style: 'margin:0' }, 'What can I get?'), h('button', { class: 'btn ghost sm', type: 'button', onclick: close }, 'Close')),
      h('p', { class: 'muted small' }, 'Odds for day ' + o.day + '. The later the day, the better your chances at rare prizes. Christmas Day has the best odds of all.'),
      ...o.tiers.map((t) => h('div', { style: 'margin-top:12px' }, h('div', { style: 'display:flex;gap:10px;align-items:center' }, tierBadge(t.tier), h('b', {}, t.one_in ? '1 in ' + t.one_in.toLocaleString() : t.pct + '%')),
        h('div', { class: 'adv-grid' }, ...t.prizes.map((p) => h('div', { class: 'adv-pz' }, h('img', { src: p.img, alt: p.name, loading: 'lazy', width: 120, height: 120 }), h('small', {}, p.name))))))));
    document.body.append(ov);
  }

  /* ------------------------------------------------------------------ page */
  const side = h('div', { class: 'adv-side' });
  const holder = h('div', { class: 'adv-holder' });
  async function load() { S = await guard(() => api('/api/advent/state')); draw(); }

  function panel() {
    if (!S || !S.state.on || S.state.day > 25) return;
    const st = S.state, today = S.today;
    const cd = h('b', { class: 'adv-cd' }, st.next_at ? left(st.next_at) : '');
    const mine = picked && S.claims[picked.day] ? S.claims[picked.day] : today;
    side.replaceChildren(
      h('div', { class: 'adv-card' }, h('div', { class: 'adv-kick' }, 'TODAY'), h('h2', { style: 'margin:0' }, 'Door ' + st.day),
        h('p', { class: 'muted small', style: 'margin:6px 0 12px' }, 'One door per person per day, on the website or in Discord. Not both. Hang on a door to open it.'),
        today ? h('button', { class: 'btn ghost', type: 'button', disabled: true }, '✓ Opened today') : h('button', { class: 'btn adv-go', type: 'button', onclick: () => claimNow(doorEls[slots.findIndex((s) => s.day === st.day)]) }, '🎁 Open door ' + st.day),
        st.day < 25 ? h('p', { class: 'small muted', style: 'margin:12px 0 0' }, 'Next door in ', cd) : h('p', { class: 'small muted', style: 'margin:12px 0 0' }, 'Merry Christmas! The best odds of the whole calendar.'),
        h('button', { class: 'btn ghost sm', type: 'button', style: 'margin-top:12px', onclick: oddsModal }, '🔎 What can I get?')),
      mine ? h('div', { class: 'adv-card' }, h('div', { class: 'adv-kick' }, 'DOOR ' + mine.day), h('div', { class: 'adv-prize' }, h('img', { src: mine.prize.img, alt: '', width: 96, height: 96 }), h('div', {}, tierBadge(mine.prize.tier), h('h3', { style: 'margin:6px 0 2px' }, mine.prize.name), h('p', { class: 'muted small', style: 'margin:0' }, mine.prize.desc))),
        mine.state === 'pending' ? h('button', { class: 'btn', type: 'button', style: 'margin-top:12px', onclick: () => reveal(mine, false) }, 'Choose a server') : mine.state === 'applied' ? h('p', { class: 'small', style: 'color:#6ed28c;margin:10px 0 0' }, '✓ Applied') : mine.state === 'queued' ? h('p', { class: 'small muted', style: 'margin:10px 0 0' }, 'Rex is applying this now...') : null) : null,
      S.profile && (S.profile.tags.length || Object.keys(S.profile.stickers).length || S.profile.lifetime) ? h('div', { class: 'adv-card' }, h('div', { class: 'adv-kick' }, 'YOUR COLLECTION'), h('p', { class: 'small', style: 'margin:6px 0 0' }, [...S.profile.tags.map((t) => t.label), ...Object.entries(S.profile.stickers).map(([k, n]) => k.replace('sticker_', '') + ' sticker × ' + n), S.profile.lifetime ? '💖 Free Lifetime Ultra' : ''].filter(Boolean).join(' · '))) : null);
  }

  function draw() {
    if (!S) return;
    const st = S.state;
    if (!st.on) { holder.replaceChildren(h('img', { class: 'adv-banner', src: '/img/advent/banner.png', alt: 'Rex Advent Calendar' }), h('div', { class: 'well center', style: 'margin-top:18px' }, h('h2', {}, 'The calendar is not open right now'), h('p', { class: 'muted' }, 'It opens in December. Join the support server to hear when the first door opens.'))); wrap.replaceChildren(holder); return; }
    if (st.day > 25) {
      const f = S.finale || { best: [] };
      holder.replaceChildren(h('div', { class: 'adv-fin' }, h('img', { class: 'hero', src: '/img/advent/merry-christmas.png', alt: 'Merry Christmas from Rex' }),
        h('p', { class: 'muted' }, f.total + ' doors opened by ' + f.people + ' people.'),
        f.best.length ? h('div', { class: 'adv-card' }, h('h3', { style: 'margin:0' }, 'Some of the best prizes given out'), h('div', { class: 'adv-grid' }, ...f.best.map((b) => h('div', { class: 'adv-pz' }, h('img', { src: b.img, alt: b.name, width: 120, height: 120 }), h('small', {}, b.name + ' × ' + b.n))))) : null,
        S.profile.claimed ? h('p', {}, 'You opened ' + S.profile.claimed + ' door' + (S.profile.claimed === 1 ? '' : 's') + '. Thank you for celebrating with us!') : null));
      wrap.replaceChildren(holder); return;
    }
    if (!holder.querySelector('.adv-stage')) {
      holder.replaceChildren(h('div', { class: 'adv-head' }, h('h1', {}, 'Rex Advent Calendar'), h('p', { class: 'muted' }, 'Brush the tree, then open the glowing door.')), h('div', { class: 'adv-main' }, h('div', { class: 'adv-scenewrap' }, stage), side));
      wrap.replaceChildren(holder); resize();
    }
    layoutDoors(); panel();
  }

  await load();
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (stage.isConnected) { resize(); layoutDoors(); } }, 150); });
  requestAnimationFrame(frame);
  setInterval(() => { const b = document.querySelector('.adv-cd'); if (b && S && S.state.next_at) { b.textContent = left(S.state.next_at); if (S.state.next_at <= Math.floor(Date.now() / 1000)) load(); } }, 1000);
  setInterval(load, 60000);
})();
