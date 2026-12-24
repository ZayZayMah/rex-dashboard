'use strict';
/* Image card editor (v2): drag, resize, rotate, crop, zoom, undo, layers. window.rexCard.editor(card, {dis, onchange}) */
window.rexCard = (function () {
  const SIZES = [['banner', 'Banner 1000×360', 1000, 360], ['wide', 'Wide 1200×500', 1200, 500], ['square', 'Square 800×800', 800, 800], ['compact', 'Compact 700×240', 700, 240], ['tall', 'Tall 600×900', 600, 900]];
  const SAMPLE = { 'user.name': 'Alex', user: 'Alex', 'user.tag': 'alex', 'user.username': 'alex', server: 'Your Server', 'server.members': '1234', member_number: '1,234', 'target.name': 'Sam', date: '1 Jan 2027', time: '12:00 UTC', 'user.top_role': 'Member', 'user.roles': '3', 'server.boosts': '14', 'server.channels': '42', 'server.roles': '18' };

  /* ---------- v3 data: shapes, icons, templates (one file), fonts */
  const FONTLIST = [['sans', 'Inter', 'Inter'], ['poppins', 'Poppins', 'Poppins'], ['montserrat', 'Montserrat', 'Montserrat'], ['oswald', 'Oswald', 'Oswald'], ['bebas', 'Bebas (tall caps)', 'Bebas Neue'], ['playfair', 'Playfair (elegant)', 'Playfair Display'], ['cinzel', 'Cinzel (classic)', 'Cinzel'], ['lobster', 'Lobster', 'Lobster'], ['pacifico', 'Pacifico (script)', 'Pacifico'], ['fredoka', 'Fredoka (round)', 'Fredoka'], ['caveat', 'Caveat (handwritten)', 'Caveat'], ['creepster', 'Creepster (spooky)', 'Creepster'], ['xmas', 'Christmas', 'Mountains of Christmas'], ['serif', 'Serif (old)', 'Playfair Display'], ['mono', 'Mono', 'monospace']];
  const FAM = {}; FONTLIST.forEach((f) => { FAM[f[0]] = f[2]; }); FAM.inter = 'Inter'; FAM.sans = 'Inter';
  if (!document.getElementById('cc-gfonts')) { const lk = document.createElement('link'); lk.id = 'cc-gfonts'; lk.rel = 'stylesheet'; lk.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Poppins:wght@400;700&family=Montserrat:wght@400;700&family=Oswald:wght@400;700&family=Bebas+Neue&family=Playfair+Display:wght@400;700&family=Cinzel:wght@400;700&family=Lobster&family=Pacifico&family=Fredoka:wght@400;700&family=Caveat:wght@400;700&family=Creepster&family=Mountains+of+Christmas:wght@400;700&display=swap'; document.head.append(lk); }
  const DATA = { shapes: null, icons: [], templates: [], waiting: [] };
  fetch('/data/card-data.json').then((r) => r.json()).then((d) => { DATA.shapes = d.shapes; DATA.icons = d.icons; DATA.templates = d.templates; DATA.waiting.splice(0).forEach((f) => { try { f(); } catch (e) { /* ignore */ } }); }).catch(() => {});
  const onData = (f) => { if (DATA.shapes) f(); else DATA.waiting.push(f); };
  const fontReady = {};
  function ensureFont(l, redraw) { const key = (l.font || 'sans') + (l.bold ? 'b' : ''); if (fontReady[key] || !document.fonts) return; fontReady[key] = 1; document.fonts.load((l.bold ? 'bold ' : '') + '20px "' + (FAM[l.font] || 'Inter') + '"').then(() => redraw()).catch(() => {}); }
  let curW = 0;
  const hexA = (hex, a) => { const m = /^#?([0-9a-f]{6})/i.exec(hex || ''); const v = m ? m[1] : '000000'; return 'rgba(' + parseInt(v.slice(0, 2), 16) + ',' + parseInt(v.slice(2, 4), 16) + ',' + parseInt(v.slice(4), 16) + ',' + a + ')'; };
  function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const PATTERNS = [['none', 'None'], ['dots', 'Dots'], ['stripes', 'Stripes'], ['grid', 'Grid'], ['crosses', 'Crosses'], ['snow', 'Snow'], ['bubbles', 'Bubbles'], ['confetti', 'Confetti'], ['stars', 'Stars'], ['snowflakes', 'Snowflakes'], ['sparkles', 'Sparkles'], ['hearts', 'Hearts'], ['bats', 'Bats'], ['moons', 'Moons'], ['pumpkins', 'Pumpkins'], ['starfield', 'Twinkling stars']];
  const PSHAPE = { snowflakes: 'snowflake', sparkles: 'sparkle', hearts: 'heart', bats: 'bat', moons: 'crescent', pumpkins: 'pumpkin', stars: 'star5' };
  function shapeFill(ctx, kind, x, y, w, h, c1, c2, flip) {
    const sp = DATA.shapes && DATA.shapes[kind]; if (!sp) return;
    sp.prims.forEach(([fk, rings]) => {
      const col = fk === 'a' ? c1 : fk === 'b' ? c2 : fk === 'w' ? '#ffffff' : fk === 'k' ? '#140c1e' : fk;
      const p = new Path2D();
      rings.forEach((r) => { for (let i = 0; i < r.length; i += 2) { const px = x + (flip ? 100 - r[i] : r[i]) * w / 100, py = y + r[i + 1] * h / 100; if (i === 0) p.moveTo(px, py); else p.lineTo(px, py); } p.closePath(); });
      ctx.fillStyle = col; ctx.fill(p, 'evenodd');
    });
  }
  function shapeOutline(ctx, kind, x, y, w, h) { const sp = DATA.shapes && DATA.shapes[kind]; ctx.beginPath(); if (!sp || !sp.prims.length) { ctx.rect(x, y, w, h); return; } sp.prims.forEach(([, rings]) => { const r = rings[0]; for (let i = 0; i < r.length; i += 2) { const px = x + r[i] * w / 100, py = y + r[i + 1] * h / 100; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); } ctx.closePath(); }); }
  let grainCv = null;
  function grainTile() { if (grainCv) return grainCv; grainCv = document.createElement('canvas'); grainCv.width = grainCv.height = 200; const x = grainCv.getContext('2d'), im = x.createImageData(200, 200), r = mulberry(99); for (let i = 0; i < im.data.length; i += 4) { const v = 128 + (r() - 0.5) * 200; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } x.putImageData(im, 0, 0); return grainCv; }
  function drawPattern(ctx, bg, W, H) {
    const p = bg.pat || {}, kind = p.kind || 'none'; if (kind === 'none') return;
    const s = p.size || 40, col = p.color || '#ffffff', al = (p.alpha == null ? 30 : p.alpha) / 100;
    ctx.save();
    if (kind === 'dots') { const r = Math.max(1, s * 0.12); ctx.fillStyle = hexA(col, al); let row = 0; for (let y = 0; y < H + s; y += s) { for (let x = row % 2 ? -Math.floor(s / 2) : 0; x < W + s; x += s) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); } row++; } }
    else if (kind === 'stripes') { ctx.strokeStyle = hexA(col, al); ctx.lineWidth = Math.max(1, Math.floor(s * 0.18)); for (let k = -H; k < W + H; k += s) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + H, H); ctx.stroke(); } }
    else if (kind === 'grid') { ctx.strokeStyle = hexA(col, al); ctx.lineWidth = 1; for (let x = 0; x <= W; x += s) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = 0; y <= H; y += s) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } }
    else if (kind === 'crosses') { ctx.strokeStyle = hexA(col, al); ctx.lineWidth = 2; for (let y = Math.floor(s / 2); y < H + s; y += s) for (let x = Math.floor(s / 2); x < W + s; x += s) { ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.stroke(); } }
    else {
      const r = mulberry(p.seed || 7);
      if (kind === 'snow' || kind === 'bubbles') { const n = Math.floor(W * H / (s * s * (kind === 'snow' ? 6 : 9))); for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H, rad = kind === 'snow' ? 1 + r() * s * 0.12 : s * (0.12 + r() * 0.3), a2 = 0.4 + r() * 0.6; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); if (kind === 'snow') { ctx.fillStyle = hexA(col, al * a2); ctx.fill(); } else { ctx.strokeStyle = hexA(col, al * a2); ctx.lineWidth = 2; ctx.stroke(); } } }
      else if (kind === 'starfield') { const n = Math.floor(W * H / (s * s * 2.2)); for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H, rad = 0.7 + r() * s * 0.035, a2 = 0.25 + r() * 0.75, sp = r(); ctx.fillStyle = hexA(col, al * a2); ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill(); if (sp > 0.92) { const L = rad * 5; ctx.strokeStyle = hexA(col, al * a2); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - L, y); ctx.lineTo(x + L, y); ctx.moveTo(x, y - L); ctx.lineTo(x, y + L); ctx.stroke(); } } }
      else if (kind === 'confetti') { const n = Math.floor(W * H / (s * s * 7)), pal = [col, '#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff']; for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H, rot = r() * 360, ci = Math.floor(r() * pal.length), a2 = 0.5 + r() * 0.5, cw = Math.max(3, s * 0.3), ch = Math.max(2, s * 0.12); ctx.save(); ctx.translate(x, y); ctx.rotate(rot * Math.PI / 180); ctx.fillStyle = hexA(pal[ci], al * a2); ctx.fillRect(-cw / 2, -ch / 2, cw, ch); ctx.restore(); } }
      else if (PSHAPE[kind] && DATA.shapes) { const n = Math.floor(W * H / (s * s * 8)); for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H; let sz = s * (0.25 + r() * 0.5); const rot = (r() - 0.5) * 60, a2 = 0.45 + r() * 0.55; sz = Math.max(6, Math.floor(sz)); ctx.save(); ctx.translate(x, y); ctx.rotate(rot * Math.PI / 180); const q = hexA(col, al * a2); ctx.globalAlpha = 1; shapeFill(ctx, PSHAPE[kind], -sz / 2, -sz / 2, sz, sz, q, q, false); ctx.restore(); } }
    }
    ctx.restore();
  }
  const sub = (t) => String(t || '').replace(/\{([a-z_.0-9]+)\}/g, (m, k) => (k in SAMPLE ? SAMPLE[k] : (k.endsWith('_icon') ? '' : k)));
  const isIcon = (s) => /^\{(user|target|server)_icon\}$/.test(s || '');
  const imgs = {};
  let sampleAvatar = null;
  function avatar() {
    if (sampleAvatar) return sampleAvatar;
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 256, 256); g.addColorStop(0, '#5865F2'); g.addColorStop(1, '#2EE6B6'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.arc(128, 100, 46, 0, 7); x.fill(); x.beginPath(); x.ellipse(128, 238, 84, 70, 0, 0, 7); x.fill();
    return (sampleAvatar = c);
  }
  function load(url, redraw) {
    if (!url) return null;
    if (imgs[url]) return imgs[url].ok ? imgs[url].img : null;
    const img = new Image(); imgs[url] = { img, ok: false }; img.onload = () => { imgs[url].ok = true; redraw(); }; img.onerror = () => { imgs[url].bad = true; }; img.src = url; return null;
  }
  const srcOf = (l, redraw) => (isIcon(l.src) ? avatar() : load(sub(l.src), redraw));
  const natural = (im) => (im ? [im.naturalWidth || im.width, im.naturalHeight || im.height] : [1, 1]);

  function pathFor(ctx, shape, x, y, w, h, radius) {
    ctx.beginPath();
    if (shape === 'circle' || shape === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    else if (shape === 'rounded') ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.18);
    else if (shape && shape !== 'square' && shape !== 'rect' && DATA.shapes && DATA.shapes[shape]) shapeOutline(ctx, shape, x, y, w, h);
    else if (radius) ctx.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2)); else ctx.rect(x, y, w, h);
  }
  function fontOf(l, size) { const f = l.font || 'sans', fam = f === 'mono' ? 'monospace' : '"' + (FAM[f] || 'Inter') + '", sans-serif'; return (l.bold ? 'bold ' : '') + (size || l.size) + 'px ' + fam; }
  const mctx = document.createElement('canvas').getContext('2d');
  function setLs(ctx, l) { try { ctx.letterSpacing = (l.ls || 0) + 'px'; } catch (e) { /* older browsers */ } }
  function ellip(ctx, t, max) { if (ctx.measureText(t).width <= max) return t; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }
  function textLayout(l) {
    let size = l.size, t = sub(l.text); if (l.upper) t = t.toUpperCase();
    const box = l.w || 0; let lines = [];
    const set = () => { mctx.font = fontOf(l, size); setLs(mctx, l); };
    set();
    if (box && l.fit === 'shrink') {
      lines = t.split('\n').slice(0, 6); const lim = Math.max(6, size * 0.35);
      while (size > lim && Math.max(...lines.map((x) => mctx.measureText(x).width)) > box) { size = Math.max(lim, size - Math.max(1, Math.floor(size * 0.06))); set(); }
      lines = lines.map((x) => ellip(mctx, x, box));
    } else if (box) {
      t.split('\n').forEach((para) => { let cur = ''; para.split(' ').forEach((w) => { const test = (cur + ' ' + w).trim(); if (mctx.measureText(test).width > box && cur) { lines.push(cur); cur = w; } else cur = test; }); lines.push(cur); });
      lines = lines.slice(0, 12);
    } else {
      lines = t.split('\n').slice(0, 12); const avail = curW && !l.rot ? curW - l.x - 8 : 0;
      if (avail > 40) { const lim = Math.max(8, size * 0.4); while (size > lim && Math.max(...lines.map((x) => mctx.measureText(x).width)) > avail) { size = Math.max(lim, size - Math.max(1, Math.floor(size * 0.06))); set(); } lines = lines.map((x) => ellip(mctx, x, avail)); }
    }
    const lh = Math.floor(size * (l.lh || 120) / 100);
    const width = box || Math.max(1, ...lines.map((x) => mctx.measureText(x).width));
    return { lines, lh, width, height: lh * lines.length, size };
  }
  function bounds(l) { if (l.t === 'text') { const m = textLayout(l); return { x: l.x, y: l.y, w: m.width, h: m.height }; } return { x: l.x, y: l.y, w: l.w, h: l.h }; }

  function paintBody(ctx, l, b, redraw) {
    if (l.t === 'rect') {
      ctx.save();
      const a2 = l.a2 === null || l.a2 === undefined || l.a2 === '' ? null : l.a2, A0 = (l.alpha == null ? 100 : l.alpha) / 100;
      if (l.c2 || a2 !== null) {
        const ang = ((l.angle == null ? 90 : l.angle) - 90) * Math.PI / 180, cx = l.x + l.w / 2, cy = l.y + l.h / 2, r = a2 !== null ? Math.abs(Math.cos(ang)) * l.w / 2 + Math.abs(Math.sin(ang)) * l.h / 2 : Math.hypot(l.w, l.h) / 2;
        const g = ctx.createLinearGradient(cx - Math.cos(ang) * r, cy - Math.sin(ang) * r, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
        if (a2 !== null) { g.addColorStop(0, hexA(l.color, A0)); g.addColorStop(1, hexA(l.c2 || l.color, a2 / 100)); } else { ctx.globalAlpha *= A0; g.addColorStop(0, l.color); g.addColorStop(1, l.c2); }
        ctx.fillStyle = g;
      } else { ctx.globalAlpha *= A0; ctx.fillStyle = l.color; }
      pathFor(ctx, l.shape || 'rect', l.x, l.y, l.w, l.h, l.radius); ctx.fill();
      if (l.border && l.border.width) { ctx.globalAlpha = (l.border.a == null ? 100 : l.border.a) / 100 * (ctx.globalAlpha < 1 && a2 === null ? 1 : 1); ctx.shadowColor = 'transparent'; ctx.lineWidth = l.border.width * 2; ctx.strokeStyle = l.border.color; ctx.save(); ctx.clip(); ctx.stroke(); ctx.restore(); }
      ctx.restore();
    } else if (l.t === 'shape') {
      ctx.save(); ctx.globalAlpha *= (l.alpha == null ? 100 : l.alpha) / 100; const sp = DATA.shapes && DATA.shapes[l.kind];
      shapeFill(ctx, l.kind, l.x, l.y, l.w, l.h, l.color || (sp && sp.da) || '#ffffff', l.c2 || (sp && sp.db) || '#ffffff', l.flip); ctx.restore();
    } else if (l.t === 'icon') {
      const im = load('/img/emoji/rexf_' + l.name + '.svg', redraw);
      if (im) { ctx.save(); if (l.flip) { ctx.translate(l.x + l.w / 2, 0); ctx.scale(-1, 1); ctx.translate(-(l.x + l.w / 2), 0); } ctx.drawImage(im, l.x, l.y, l.w, l.h); ctx.restore(); }
    } else if (l.t === 'image') {
      const bw = (l.border && l.border.width) || 0;
      if (bw) { pathFor(ctx, l.shape, l.x - bw, l.y - bw, l.w + bw * 2, l.h + bw * 2); ctx.fillStyle = l.border.color; ctx.fill(); }
      pathFor(ctx, l.shape, l.x, l.y, l.w, l.h); ctx.save(); ctx.clip();
      const f = l.filt; if (f && (f.gray || f.blur || (f.bright && f.bright !== 100))) { try { ctx.filter = 'grayscale(' + (f.gray || 0) + '%) blur(' + (f.blur || 0) + 'px) brightness(' + (f.bright || 100) + '%)'; } catch (e) { /* no filters */ } }
      const im = srcOf(l, redraw);
      if (im) {
        const [iw, ih] = natural(im), c = l.crop || { x: 0, y: 0, w: 1, h: 1 };
        const sx = c.x * iw, sy = c.y * ih, sw = c.w * iw, sh = c.h * ih;
        if (l.flip) { ctx.translate(l.x + l.w / 2, 0); ctx.scale(-1, 1); ctx.translate(-(l.x + l.w / 2), 0); }
        if (l.fit === 'contain') { const s = Math.min(l.w / sw, l.h / sh), dw = sw * s, dh = sh * s; ctx.drawImage(im, sx, sy, sw, sh, l.x + (l.w - dw) / 2, l.y + (l.h - dh) / 2, dw, dh); }
        else { const s = Math.max(l.w / sw, l.h / sh), dw = l.w / s, dh = l.h / s; ctx.drawImage(im, sx + (sw - dw) / 2, sy + (sh - dh) / 2, dw, dh, l.x, l.y, l.w, l.h); }
      } else { const g = ctx.createLinearGradient(l.x, l.y, l.x + l.w, l.y + l.h); g.addColorStop(0, '#5865F2'); g.addColorStop(1, '#2EE6B6'); ctx.fillStyle = g; ctx.fillRect(l.x, l.y, l.w, l.h); }
      ctx.restore();
    } else if (l.t === 'text') {
      ensureFont(l, redraw);
      const m = textLayout(l), pl = l.plate && l.plate.on ? l.plate : null;
      if (pl) { ctx.save(); ctx.globalAlpha *= (pl.alpha == null ? 55 : pl.alpha) / 100; ctx.fillStyle = pl.color || '#000'; ctx.beginPath(); ctx.roundRect(l.x - pl.pad, l.y - pl.pad, m.width + pl.pad * 2, m.height + pl.pad * 2, pl.radius || 0); ctx.fill(); ctx.restore(); }
      ctx.font = fontOf(l, m.size); setLs(ctx, l); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      let fillStyle = l.color;
      if (l.g2) { const a = ((l.gang == null ? 90 : l.gang) - 90) * Math.PI / 180, cx = l.x + m.width / 2, cy = l.y + m.height / 2, r = Math.hypot(m.width, m.height) / 2 || 1; const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.addColorStop(0, l.color); g.addColorStop(1, l.g2); fillStyle = g; }
      m.lines.forEach((line, i) => {
        const w = ctx.measureText(line).width; let x = l.x; if (l.w && l.align === 'center') x = l.x + (l.w - w) / 2; else if (l.w && l.align === 'right') x = l.x + l.w - w;
        const y = l.y + i * m.lh + (m.lh - m.size) / 2 - m.size * 0.12;
        if (l.shadow) { ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(line, x + 2, y + 2); }
        if (l.stroke && l.stroke.width) { ctx.lineWidth = l.stroke.width * 2; ctx.strokeStyle = l.stroke.color; ctx.lineJoin = 'round'; ctx.strokeText(line, x, y); }
        ctx.fillStyle = fillStyle; ctx.fillText(line, x, y);
      });
    }
  }
  function drawLayer(ctx, l, redraw) {
    const b = bounds(l); ctx.save();
    ctx.globalAlpha = (l.op == null ? 100 : l.op) / 100;
    if (l.rot) { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(l.rot * Math.PI / 180); ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2)); }
    if (l.blur) { try { ctx.filter = 'blur(' + l.blur + 'px)'; } catch (e) { /* no filters */ } }
    const gl = l.gl && l.gl.a > 0 ? l.gl : null, sh = l.sh && l.sh.a > 0 ? l.sh : null;
    if (gl) { ctx.save(); ctx.shadowColor = hexA(gl.color, Math.min(1, gl.a / 100 * 1.3)); ctx.shadowBlur = gl.s * 1.6; paintBody(ctx, l, b, redraw); if (!sh) paintBody(ctx, l, b, redraw); ctx.restore(); }
    if (sh) { ctx.save(); ctx.shadowColor = hexA(sh.color, sh.a / 100); ctx.shadowBlur = sh.b; ctx.shadowOffsetX = sh.x; ctx.shadowOffsetY = sh.y; paintBody(ctx, l, b, redraw); ctx.restore(); }
    if (!gl && !sh) paintBody(ctx, l, b, redraw);
    ctx.restore();
  }
  function draw(canvas, card) {
    const ctx = canvas.getContext('2d'); canvas.width = card.w; canvas.height = card.h; curW = card.w;
    const redraw = () => draw(canvas, card), bg = card.bg;
    if (bg.type === 'gradient') { const a = ((bg.angle || 0) - 90) * Math.PI / 180, cx = card.w / 2, cy = card.h / 2, r = Math.hypot(card.w, card.h) / 2;
      const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.addColorStop(0, bg.c1); g.addColorStop(1, bg.c2); ctx.fillStyle = g; }
    else if (bg.type === 'radial') { const g = ctx.createRadialGradient(card.w / 2, card.h / 2, 0, card.w / 2, card.h / 2, Math.max(card.w, card.h) / 2 * 1.05); g.addColorStop(0, bg.c1); g.addColorStop(1, bg.c2); ctx.fillStyle = g; }
    else ctx.fillStyle = bg.c1;
    ctx.fillRect(0, 0, card.w, card.h);
    if (bg.type === 'image' && bg.url) { const im = load(sub(bg.url), redraw); if (im) { const [iw, ih] = natural(im), s = Math.max(card.w / iw, card.h / ih); ctx.save(); if (bg.blur) { try { ctx.filter = 'blur(' + bg.blur + 'px)'; } catch (e) { /* no filters */ } } ctx.drawImage(im, (card.w - iw * s) / 2, (card.h - ih * s) / 2, iw * s, ih * s); ctx.restore(); ctx.fillStyle = 'rgba(0,0,0,' + ((bg.dim || 0) / 100) + ')'; ctx.fillRect(0, 0, card.w, card.h); } }
    drawPattern(ctx, bg, card.w, card.h);
    if (bg.grain) { const g = grainTile(); ctx.save(); ctx.globalAlpha = Math.min(1, bg.grain / 100 * 0.35); ctx.fillStyle = ctx.createPattern(g, 'repeat'); ctx.globalCompositeOperation = 'overlay'; ctx.fillRect(0, 0, card.w, card.h); ctx.restore(); }
    if (bg.vig) { ctx.save(); ctx.translate(card.w / 2, card.h / 2); ctx.scale(card.w / 2, card.h / 2); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(90 / 255, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + (bg.vig / 100) + ')'); ctx.fillStyle = g; ctx.fillRect(-2, -2, 4, 4); ctx.restore(); }
    card.layers.forEach((l) => { if (!l.hide) drawLayer(ctx, l, redraw); });
  }

  const def = () => ({ w: 1000, h: 360, bg: { type: 'gradient', c1: '#1b2440', c2: '#0b1020', angle: 135, url: '', dim: 35 }, layers: [] });
  const LAYER = {
    text: () => ({ t: 'text', x: 300, y: 120, text: 'Welcome {user.name}!', size: 56, color: '#ffffff', align: 'left', bold: true, shadow: true, w: 0, font: 'sans', rot: 0, op: 100, lh: 120, plate: { on: false, color: '#000000', alpha: 55, pad: 14, radius: 12 }, stroke: { width: 0, color: '#000000' } }),
    image: () => ({ t: 'image', x: 60, y: 80, w: 200, h: 200, src: '{user_icon}', shape: 'circle', border: { width: 6, color: '#ffffff' }, rot: 0, op: 100, fit: 'cover', crop: null, flip: false }),
    rect: () => ({ t: 'rect', x: 0, y: 260, w: 1000, h: 100, color: '#000000', alpha: 40, radius: 0, shape: 'rect', rot: 0, op: 100, c2: '', angle: 90, border: { width: 0, color: '#ffffff' } }),
    ellipse: () => ({ t: 'rect', x: 400, y: 100, w: 160, h: 160, color: '#5865F2', alpha: 90, radius: 0, shape: 'ellipse', rot: 0, op: 100, c2: '#2EE6B6', angle: 45, border: { width: 0, color: '#ffffff' } }),
  };
  function normalise(card) { const d = def(); const c = (card && typeof card === 'object') ? card : {}; c.w = c.w || d.w; c.h = c.h || d.h; c.bg = Object.assign(d.bg, c.bg || {}); c.layers = Array.isArray(c.layers) ? c.layers : []; return c; }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const NAME = { text: 'Text', image: 'Picture', rect: 'Box', shape: 'Shape', icon: 'Icon' };
  const ICON = { text: '🔤', image: '🖼️', rect: '▭', shape: '⬟', icon: '⭐' };
  LAYER.shape = (kind) => { const sp0 = (DATA.shapes && DATA.shapes[kind || 'star5']) || {}, ar = sp0.ar || 1, wide = ar > 2; const h0 = wide ? Math.round(500 / ar) : 160, w0 = wide ? 500 : Math.round(160 * ar); return ({ t: 'shape', kind: kind || 'star5', x: 0, y: 0, w: w0, h: h0, color: (DATA.shapes && DATA.shapes[kind || 'star5'] || {}).da || '#ffd23f', c2: (DATA.shapes && DATA.shapes[kind || 'star5'] || {}).db || '#ff9f1c', alpha: 100, flip: false, rot: 0, op: 100  }); };
  LAYER.icon = (name) => ({ t: 'icon', name: name || 'party', x: 0, y: 0, w: 96, h: 96, flip: false, rot: 0, op: 100 });
  const FXLAYERS = { text: 1, image: 1, rect: 1, shape: 1, icon: 1 };

  function editor(card, o) {
    const dis = !!o.dis, c = normalise(card);
    let sel = -1, zoom = 0, fit = true; const hist = [clone(c)]; let hi = 0;
    const canvas = h('canvas', { class: 'cc-canvas' });
    const over = h('div', { class: 'cc-over', tabindex: '0', 'aria-label': 'Card canvas. Drag things to move them, arrow keys nudge.' });
    const stage = h('div', { class: 'cc-stage' }, h('div', { class: 'cc-sheet' }, canvas, over));
    const side = h('div', { class: 'cc-side' }), bar = h('div', { class: 'cc-bar' });
    const wrap = h('div', { class: 'cc cardedit' }, bar, h('div', { class: 'cc-main' }, stage, side));
    const guides = [];
    let tab = 'edit', tplQ = '', tplKind = (o && o.kind) || 'all';

    const redraw = () => draw(canvas, c);
    onData(() => { redraw(); if (tab !== 'edit') paintSide(); });
    const emit = () => { redraw(); o.onchange(c); };
    function snap(push) { if (push) { hist.length = hi + 1; hist.push(clone(c)); if (hist.length > 80) hist.shift(); hi = hist.length - 1; } }
    function restore(i) { const s = hist[i]; c.w = s.w; c.h = s.h; c.bg = clone(s.bg); c.layers = clone(s.layers); hi = i; if (sel >= c.layers.length) sel = -1; emit(); paintAll(); }
    const commit = () => { snap(true); emit(); };

    /* ---------- sizing / zoom */
    function applyZoom() {
      const avail = Math.max(240, stage.clientWidth - 24 || 600);
      const z = fit ? Math.min(1, avail / c.w) : zoom; zoom = z;
      canvas.style.width = c.w * z + 'px'; canvas.style.height = c.h * z + 'px'; over.style.width = c.w * z + 'px'; over.style.height = c.h * z + 'px';
      const zl = bar.querySelector('.cc-zl'); if (zl) zl.textContent = Math.round(z * 100) + '%';
      paintHandles();
    }
    const setZoom = (z) => { fit = false; zoom = Math.max(0.15, Math.min(3, z)); applyZoom(); };

    /* ---------- hit testing & handles */
    const center = (l) => { const b = bounds(l); return [b.x + b.w / 2, b.y + b.h / 2]; };
    const rotPt = (px, py, cx, cy, deg) => { const a = deg * Math.PI / 180, dx = px - cx, dy = py - cy; return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)]; };
    function hit(px, py) {
      for (let i = c.layers.length - 1; i >= 0; i--) {
        const l = c.layers[i]; if (l.hide || l.lock) continue; const b = bounds(l), [cx, cy] = center(l), [rx, ry] = rotPt(px, py, cx, cy, -(l.rot || 0));
        const pad = l.t === 'text' && l.plate && l.plate.on ? l.plate.pad : 4;
        if (rx >= b.x - pad && rx <= b.x + b.w + pad && ry >= b.y - pad && ry <= b.y + b.h + pad) return i;
      }
      return -1;
    }
    function canvasPt(ev) { const r = canvas.getBoundingClientRect(); return [(ev.clientX - r.left) / zoom, (ev.clientY - r.top) / zoom]; }
    const HANDLES = [['nw', -1, -1], ['n', 0, -1], ['ne', 1, -1], ['e', 1, 0], ['se', 1, 1], ['s', 0, 1], ['sw', -1, 1], ['w', -1, 0]];
    function paintHandles() {
      over.replaceChildren(); guides.length = 0;
      const l = c.layers[sel]; if (!l || dis) return;
      const b = bounds(l), z = zoom;
      const box = h('div', { class: 'cc-box', style: `left:${b.x * z}px;top:${b.y * z}px;width:${b.w * z}px;height:${b.h * z}px;transform:rotate(${l.rot || 0}deg)` });
      const hs = l.t === 'text' ? HANDLES.filter((x) => x[0] === 'e' || x[0] === 'w' || x[0] === 'se' || x[0] === 'sw' || x[0] === 'ne' || x[0] === 'nw') : HANDLES;
      if (!l.lock) {
        hs.forEach(([k, dx, dy]) => box.append(h('i', { class: 'cc-h cc-' + k, 'data-h': k, style: `left:${(dx + 1) * 50}%;top:${(dy + 1) * 50}%` })));
        box.append(h('i', { class: 'cc-h cc-rot', 'data-h': 'rot' }));
      }
      over.append(box);
    }

    /* ---------- pointer interaction */
    let drag = null;
    function guideLines(g) { over.querySelectorAll('.cc-guide').forEach((n) => n.remove()); g.forEach(([a, v]) => over.append(h('div', { class: 'cc-guide ' + a, style: a === 'v' ? `left:${v * zoom}px` : `top:${v * zoom}px` }))); }
    function snapMove(l, nx, ny) {
      const b = bounds(l), w = b.w, hh = b.h, T = 7 / zoom, xs = [0, c.w / 2, c.w], ys = [0, c.h / 2, c.h], g = [];
      c.layers.forEach((m, i) => { if (m !== l && !m.hide) { const q = bounds(m); xs.push(q.x, q.x + q.w / 2, q.x + q.w); ys.push(q.y, q.y + q.h / 2, q.y + q.h); } });
      let bx = null, by = null;
      [[nx, 0], [nx + w / 2, w / 2], [nx + w, w]].forEach(([v, off]) => xs.forEach((t) => { if (Math.abs(v - t) < T && (bx === null || Math.abs(v - t) < Math.abs(bx.d))) bx = { d: t - v, t }; }));
      [[ny, 0], [ny + hh / 2, hh / 2], [ny + hh, hh]].forEach(([v]) => ys.forEach((t) => { if (Math.abs(v - t) < T && (by === null || Math.abs(v - t) < Math.abs(by.d))) by = { d: t - v, t }; }));
      if (bx) { nx += bx.d; g.push(['v', bx.t]); } if (by) { ny += by.d; g.push(['h', by.t]); }
      return [nx, ny, g];
    }
    over.addEventListener('pointerdown', (ev) => {
      if (dis) return; over.focus({ preventScroll: true });
      const hk = ev.target.dataset && ev.target.dataset.h, l = c.layers[sel], [px, py] = canvasPt(ev);
      if (hk && l) {
        const b = bounds(l); drag = { kind: hk, l, px, py, b: { ...b }, s: { x: l.x, y: l.y, w: l.w, h: l.h, size: l.size, rot: l.rot || 0 }, moved: false };
      } else {
        const i = hit(px, py);
        if (i !== sel) { sel = i; paintAll(); }
        if (i >= 0) { const m = c.layers[i]; drag = { kind: 'move', l: m, px, py, s: { x: m.x, y: m.y }, moved: false }; } else drag = null;
      }
      if (drag) { over.setPointerCapture(ev.pointerId); ev.preventDefault(); }
    });
    over.addEventListener('pointermove', (ev) => {
      if (!drag) return; const [px, py] = canvasPt(ev), l = drag.l; drag.moved = true;
      if (drag.kind === 'move') {
        let nx = drag.s.x + (px - drag.px), ny = drag.s.y + (py - drag.py), g = [];
        if (!ev.altKey) [nx, ny, g] = snapMove(l, nx, ny); l.x = Math.round(nx); l.y = Math.round(ny); guideLines(g);
      } else if (drag.kind === 'rot') {
        const [cx, cy] = [drag.b.x + drag.b.w / 2, drag.b.y + drag.b.h / 2]; let a = Math.atan2(py - cy, px - cx) * 180 / Math.PI + 90; if (a > 180) a -= 360; if (ev.shiftKey || Math.abs(a % 45) < 4) a = Math.round(a / 15) * 15; l.rot = Math.round(a);
      } else {
        const hd = HANDLES.find((x) => x[0] === drag.kind), dx = hd[1], dy = hd[2], rot = drag.s.rot;
        const [ldx, ldy] = rotPt(px - drag.px, py - drag.py, 0, 0, -rot), b0 = drag.b, [cx0, cy0] = [b0.x + b0.w / 2, b0.y + b0.h / 2];
        if (l.t === 'text') {
          if (dy === 0) { const nw = Math.max(40, Math.round(b0.w + dx * ldx)); l.w = nw; const sh = rotPt(dx * (nw - b0.w) / 2, 0, 0, 0, rot); const ncx = cx0 + sh[0], ncy = cy0 + sh[1]; l.x = Math.round(ncx - nw / 2); l.y = Math.round(ncy - bounds(l).h / 2); }
          else { const k = Math.max(0.2, 1 + (dx * ldx + dy * ldy) / Math.max(40, b0.w)); l.size = Math.max(8, Math.min(220, Math.round(drag.s.size * k))); if (l.w) l.w = Math.round(drag.b.w * k); const nb = bounds(l); l.x = Math.round(dx < 0 ? b0.x + b0.w - nb.w : b0.x); l.y = Math.round(dy < 0 ? b0.y + b0.h - nb.h : b0.y); }
        } else {
          let dw = dx * ldx, dh = dy * ldy; const keep = l.t === 'image' ? !ev.altKey : ev.shiftKey;
          if (keep && dx && dy) { const r = b0.w / b0.h, d = Math.abs(dw) > Math.abs(dh * r) ? dw : dh * r; dw = d; dh = d / r; }
          else if (keep && dx && !dy) dh = 0;
          let nw = Math.max(8, Math.round(b0.w + dx * dw * (dx ? 1 : 0))), nh = Math.max(8, Math.round(b0.h + dy * dh * (dy ? 1 : 0)));
          if (!dx) nw = b0.w; if (!dy) nh = b0.h;
          const sh = rotPt(dx * (nw - b0.w) / 2, dy * (nh - b0.h) / 2, 0, 0, rot);
          l.w = nw; l.h = nh; l.x = Math.round(cx0 + sh[0] - nw / 2); l.y = Math.round(cy0 + sh[1] - nh / 2);
        }
      }
      redraw(); paintHandles(); syncFields();
    });
    let lastTap = { t: 0, i: -2 };
    let lastEdit = 0;
    function editText(i) { const l = c.layers[i]; if (!l || l.t !== 'text' || dis || Date.now() - lastEdit < 800) return; lastEdit = Date.now(); const t = prompt('Edit the text (you can use {user.name}, {server} and the other variables)', l.text); if (t != null) { l.text = t.slice(0, 220); commit(); paintAll(); } lastEdit = Date.now(); }
    const end = (ev) => {
      if (drag && !drag.moved && ev && ev.type === 'pointerup' && ev.pointerType !== 'mouse' && drag.kind === 'move') { /* touch: a quick second tap on the same thing edits it */
        const now = Date.now(), i = c.layers.indexOf(drag.l);
        if (lastTap.i === i && now - lastTap.t < 450) { lastTap = { t: 0, i: -2 }; if (drag.l.t === 'text') { drag = null; editText(i); return; } if (drag.l.t === 'image') { drag = null; cropMode(c.layers[i]); return; } } else lastTap = { t: now, i };
      }
      if (drag && drag.moved) commit(); drag = null; over.querySelectorAll('.cc-guide').forEach((n) => n.remove()); };
    over.addEventListener('pointerup', end); over.addEventListener('pointercancel', end);
    over.addEventListener('dblclick', (ev) => { const i = hit(...canvasPt(ev)); if (i >= 0 && c.layers[i].t === 'text') editText(i); else if (i >= 0 && c.layers[i].t === 'image') cropMode(c.layers[i]); });
    over.addEventListener('keydown', (ev) => {
      if (dis) return; const l = c.layers[sel], k = ev.key;
      if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === 'z') { ev.preventDefault(); if (ev.shiftKey) { if (hi < hist.length - 1) restore(hi + 1); } else if (hi > 0) restore(hi - 1); return; }
      if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === 'y') { ev.preventDefault(); if (hi < hist.length - 1) restore(hi + 1); return; }
      if (!l) return;
      if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === 'd') { ev.preventDefault(); dupe(); return; }
      if (k === 'Delete' || k === 'Backspace') { ev.preventDefault(); del(); return; }
      if (k === 'Escape') { sel = -1; paintAll(); return; }
      const step = ev.shiftKey ? 10 : 1, mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k];
      if (mv && !l.lock) { ev.preventDefault(); l.x += mv[0]; l.y += mv[1]; commit(); paintHandles(); syncFields(); }
    });
    stage.addEventListener('wheel', (ev) => { if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); setZoom(zoom * (ev.deltaY < 0 ? 1.1 : 0.9)); } }, { passive: false });

    /* ---------- actions */
    function add(t, arg) { if (c.layers.length >= 60) return; const l = LAYER[t](arg); l.x = Math.round((c.w - (l.w || 300)) / 2); l.y = Math.round((c.h - (l.h || 60)) / 2); if (t === 'rect') { l.w = Math.round(c.w * 0.6); l.h = Math.round(c.h * 0.25); l.x = Math.round((c.w - l.w) / 2); l.y = Math.round(c.h * 0.65); } c.layers.push(l); sel = c.layers.length - 1; commit(); paintAll(); }
    function dupe() { const l = c.layers[sel]; if (!l || c.layers.length >= 60) return; const n = clone(l); n.x += 24; n.y += 24; c.layers.splice(sel + 1, 0, n); sel++; commit(); paintAll(); }
    function del() { if (sel < 0) return; c.layers.splice(sel, 1); sel = Math.min(sel, c.layers.length - 1); commit(); paintAll(); }
    function order(d) { const i = sel, j = i + d; if (i < 0 || j < 0 || j >= c.layers.length) return; c.layers.splice(j, 0, c.layers.splice(i, 1)[0]); sel = j; commit(); paintAll(); }
    function alignTo(how) { const l = c.layers[sel]; if (!l) return; const b = bounds(l), dx = b.x - l.x, dy = b.y - l.y;
      if (how === 'l') l.x = 0 - dx; if (how === 'c') l.x = Math.round((c.w - b.w) / 2) - dx; if (how === 'r') l.x = c.w - b.w - dx;
      if (how === 't') l.y = 0 - dy; if (how === 'm') l.y = Math.round((c.h - b.h) / 2) - dy; if (how === 'b') l.y = c.h - b.h - dy; commit(); paintHandles(); syncFields(); }

    /* ---------- crop */
    function cropMode(l) {
      if (l.t !== 'image') return; const im = srcOf(l, () => cropMode(l)); if (!im) { alert('The picture is still loading, or it is not a valid link. Try again in a moment.'); return; }
      const [iw, ih] = natural(im), maxw = Math.min(560, stage.clientWidth - 40), sc = Math.min(maxw / iw, 380 / ih), W = Math.round(iw * sc), H = Math.round(ih * sc);
      const cr = Object.assign({ x: 0, y: 0, w: 1, h: 1 }, l.crop || {}), cv = h('canvas', { width: W, height: H, style: `width:${W}px;height:${H}px` }); cv.getContext('2d').drawImage(im, 0, 0, W, H);
      const rect = h('div', { class: 'cc-crop' }), shade = h('div', { class: 'cc-shade' }, cv, rect); const box = h('div', { class: 'cc-cropbox', style: `width:${W}px;height:${H}px` }, shade);
      const place = () => { rect.style.cssText = `left:${cr.x * W}px;top:${cr.y * H}px;width:${cr.w * W}px;height:${cr.h * H}px`; };
      ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach((k) => { const hd = HANDLES.find((x) => x[0] === k); rect.append(h('i', { class: 'cc-h', 'data-h': k, style: `left:${(hd[1] + 1) * 50}%;top:${(hd[2] + 1) * 50}%` })); });
      let d = null;
      box.addEventListener('pointerdown', (ev) => { const r = box.getBoundingClientRect(), x = (ev.clientX - r.left) / W, y = (ev.clientY - r.top) / H, k = ev.target.dataset && ev.target.dataset.h; d = { k: k || (x > cr.x && x < cr.x + cr.w && y > cr.y && y < cr.y + cr.h ? 'move' : null), x, y, s: { ...cr } }; if (d.k) { box.setPointerCapture(ev.pointerId); ev.preventDefault(); } });
      box.addEventListener('pointermove', (ev) => { if (!d || !d.k) return; const r = box.getBoundingClientRect(), x = (ev.clientX - r.left) / W, y = (ev.clientY - r.top) / H, dx = x - d.x, dy = y - d.y, s = d.s;
        if (d.k === 'move') { cr.x = Math.max(0, Math.min(1 - s.w, s.x + dx)); cr.y = Math.max(0, Math.min(1 - s.h, s.y + dy)); }
        else { let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h; if (d.k.includes('w')) x0 = Math.max(0, Math.min(x1 - 0.03, s.x + dx)); if (d.k.includes('e')) x1 = Math.min(1, Math.max(x0 + 0.03, x1 + dx)); if (d.k.includes('n')) y0 = Math.max(0, Math.min(y1 - 0.03, s.y + dy)); if (d.k.includes('s')) y1 = Math.min(1, Math.max(y0 + 0.03, y1 + dy)); cr.x = x0; cr.y = y0; cr.w = x1 - x0; cr.h = y1 - y0; }
        place(); });
      box.addEventListener('pointerup', () => { d = null; });
      const close = () => back.remove();
      const apply = () => { const full = cr.w > 0.99 && cr.h > 0.99; l.crop = full ? null : { x: +cr.x.toFixed(4), y: +cr.y.toFixed(4), w: +cr.w.toFixed(4), h: +cr.h.toFixed(4) }; if (!full) { const ratio = (cr.w * iw) / (cr.h * ih); l.h = Math.max(16, Math.round(l.w / ratio)); } commit(); paintAll(); close(); };
      const back = h('div', { class: 'modal-back cc-cropback' }, h('div', { class: 'modal', role: 'dialog', 'aria-label': 'Crop picture' }, h('h2', {}, 'Crop picture'), h('p', { class: 'muted small' }, 'Drag the box or its handles to choose the part you want to keep.'), box,
        h('div', { class: 'cc-row' }, h('button', { type: 'button', class: 'btn', onclick: apply }, 'Use this crop'), h('button', { type: 'button', class: 'btn ghost', onclick: () => { Object.assign(cr, { x: 0, y: 0, w: 1, h: 1 }); place(); } }, 'Reset'), h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Cancel'))));
      document.body.append(back); place();
    }

    /* ---------- side panel */
    const fieldRefs = [];
    function syncFields() { fieldRefs.forEach((f) => f()); }
    const row = (...k) => h('div', { class: 'cc-fields' }, ...k);
    function num(obj, k, label, min, max, step) { const inp = h('input', { type: 'number', min, max, step: step || 1, disabled: dis ? true : null, oninput: (e) => { const v = parseFloat(e.target.value); if (!isNaN(v)) { obj[k] = Math.max(min, Math.min(max, v)); redraw(); paintHandles(); } }, onchange: commit }); inp.value = obj[k] == null ? '' : Math.round(obj[k] * 100) / 100; fieldRefs.push(() => { if (document.activeElement !== inp) inp.value = obj[k] == null ? '' : Math.round(obj[k] * 100) / 100; }); return h('label', { class: 'cc-f' }, h('span', {}, label), inp); }
    function txt(obj, k, label, ph, area) { const inp = h(area ? 'textarea' : 'input', Object.assign({ maxlength: 220, placeholder: ph || '', disabled: dis ? true : null, oninput: (e) => { obj[k] = e.target.value; redraw(); paintHandles(); }, onchange: commit }, area ? { rows: 2 } : { type: 'text' })); inp.value = obj[k] || ''; return h('label', { class: 'cc-f wide' }, h('span', {}, label), inp); }
    function colr(obj, k, label) { const inp = h('input', { type: 'color', disabled: dis ? true : null, oninput: (e) => { obj[k] = e.target.value; redraw(); }, onchange: commit }); inp.value = /^#[0-9a-f]{6}$/i.test(obj[k] || '') ? obj[k] : '#ffffff'; return h('label', { class: 'cc-f' }, h('span', {}, label), inp); }
    function selc(obj, k, label, opts, after) { const s = h('select', { disabled: dis ? true : null, onchange: (e) => { obj[k] = e.target.value; commit(); if (after) paintAll(); else paintHandles(); } }, opts.map(([a, b]) => h('option', { value: a }, b))); s.value = obj[k] == null ? opts[0][0] : obj[k]; return h('label', { class: 'cc-f' }, h('span', {}, label), s); }
    function chk(obj, k, label, after) { return h('label', { class: 'cc-chk' }, h('input', { type: 'checkbox', checked: obj[k] ? true : null, disabled: dis ? true : null, onchange: (e) => { obj[k] = e.target.checked; commit(); if (after) paintAll(); } }), ' ' + label); }
    const btn = (label, fn, cls, title) => h('button', { type: 'button', class: 'btn ghost sm ' + (cls || ''), title: title || label, disabled: dis ? true : null, onclick: fn }, label);

    function propsFor(l) {
      const f = [];
      if (l.t === 'text') {
        l.plate = l.plate || { on: false, color: '#000000', alpha: 55, pad: 14, radius: 12 }; l.stroke = l.stroke || { width: 0, color: '#000000' };
        f.push(btn('✏️ Edit text', () => editText(c.layers.indexOf(l)), '', 'Type new text for this'), txt(l, 'text', 'Text', 'Welcome {user.name}!', true), row(num(l, 'size', 'Size', 8, 220), colr(l, 'color', 'Colour'), selc(l, 'font', 'Font', FONTLIST.map((f) => [f[0], f[1]]), true), selc(l, 'align', 'Align (needs a width)', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']])),
          row(num(l, 'w', 'Width (0 = auto)', 0, 1400), num(l, 'lh', 'Line height %', 80, 250)), row(chk(l, 'bold', 'Bold'), chk(l, 'shadow', 'Shadow'), chk(l, 'upper', 'CAPITALS')),
          h('div', { class: 'cc-sub' }, h('b', {}, 'Outline'), row(num(l.stroke, 'width', 'Thickness', 0, 20), colr(l.stroke, 'color', 'Colour'))),
          h('div', { class: 'cc-sub' }, chk(l.plate, 'on', 'Background behind the text (keeps it readable)', true), l.plate.on ? row(colr(l.plate, 'color', 'Colour'), num(l.plate, 'alpha', 'Opacity %', 0, 100), num(l.plate, 'pad', 'Padding', 0, 80), num(l.plate, 'radius', 'Corners', 0, 80)) : null));
      } else if (l.t === 'image') {
        l.border = l.border || { width: 0, color: '#ffffff' };
        f.push(txt(l, 'src', 'Picture', '{user_icon}, {server_icon} or https link'), row(btn('✂️ Crop…', () => cropMode(l)), btn('Clear crop', () => { l.crop = null; commit(); paintAll(); }), btn('↔ Flip', () => { l.flip = !l.flip; commit(); paintAll(); })),
          row(selc(l, 'shape', 'Shape', [['circle', 'Circle'], ['rounded', 'Rounded'], ['square', 'Square']]), selc(l, 'fit', 'Fit', [['cover', 'Fill (crops edges)'], ['contain', 'Show whole picture']])),
          h('div', { class: 'cc-sub' }, h('b', {}, 'Border'), row(num(l.border, 'width', 'Thickness', 0, 30), colr(l.border, 'color', 'Colour'))));
      } else {
        l.border = l.border || { width: 0, color: '#ffffff' };
        f.push(row(colr(l, 'color', 'Colour'), l.c2 ? colr(l, 'c2', 'Colour 2') : null, l.c2 ? num(l, 'angle', 'Angle', 0, 360) : null, num(l, 'alpha', 'Opacity %', 0, 100)), row(selc(l, 'shape', 'Shape', [['rect', 'Rectangle'], ['ellipse', 'Circle / oval']], true), num(l, 'radius', 'Corner radius', 0, 400)),
          l.c2 ? btn('Remove gradient', () => { l.c2 = ''; commit(); paintAll(); }) : btn('Add a second colour (gradient)', () => { l.c2 = '#2EE6B6'; commit(); paintAll(); }), h('div', { class: 'cc-sub' }, h('b', {}, 'Outline'), row(num(l.border, 'width', 'Thickness', 0, 40), colr(l.border, 'color', 'Colour'))));
      }

      if (l.t === 'text') {
        f.push(h('div', { class: 'cc-sub' }, h('b', {}, 'Long names'), row(selc(l, 'fit', 'When too long', [['wrap', 'Wrap onto lines'], ['shrink', 'Shrink to fit']], true), num(l, 'ls', 'Letter space', -5, 40))),
          h('div', { class: 'cc-sub' }, h('b', {}, 'Gradient text'), l.g2 ? row(colr(l, 'g2', 'Colour 2'), num(l, 'gang', 'Angle', 0, 360), btn('Remove', () => { l.g2 = ''; commit(); paintAll(); })) : btn('Add a second colour', () => { l.g2 = '#ffd23f'; l.gang = 90; commit(); paintAll(); })));
      } else if (l.t === 'image') {
        l.filt = l.filt || { gray: 0, blur: 0, bright: 100 };
        const shapes = [['circle', 'Circle'], ['rounded', 'Rounded'], ['square', 'Square']].concat(['star5', 'heart', 'hexagon', 'octagon', 'diamond', 'shield', 'cloud', 'flower', 'badge', 'burst', 'blob'].filter((k) => DATA.shapes && DATA.shapes[k]).map((k) => [k, (DATA.shapes[k].label || k)]));
        f.push(selc(l, 'shape', 'Cut into', shapes), h('div', { class: 'cc-sub' }, h('b', {}, 'Picture effects'), row(num(l.filt, 'gray', 'Black & white %', 0, 100), num(l.filt, 'blur', 'Blur', 0, 20), num(l.filt, 'bright', 'Brightness %', 40, 180))));
      } else if (l.t === 'shape') {
        const kinds = DATA.shapes ? Object.keys(DATA.shapes) : [l.kind];
        f.push(row(selc(l, 'kind', 'Shape', kinds.map((k) => [k, (DATA.shapes && DATA.shapes[k] && DATA.shapes[k].label) || k]), true), colr(l, 'color', 'Main colour'), colr(l, 'c2', 'Second colour'), num(l, 'alpha', 'Opacity %', 0, 100)), row(chk(l, 'flip', '↔ Flip')));
      } else if (l.t === 'icon') {
        f.push(row(selc(l, 'name', 'Icon', DATA.icons.map((k) => [k, k.replace(/_/g, ' ')]), true), chk(l, 'flip', '↔ Flip')));
      }
      if (l.t === 'rect') { l.border = l.border || { width: 0, color: '#ffffff', a: 100 }; f.push(h('div', { class: 'cc-sub' }, h('b', {}, 'Fade'), row(num(l, 'a2', 'End opacity % (blank = no fade)', 0, 100), num(l, 'angle', 'Fade angle', 0, 360), num(l.border, 'a', 'Border opacity %', 0, 100)))); }
      if (FXLAYERS[l.t]) {
        l.sh = l.sh || { x: 4, y: 6, b: 10, color: '#000000', a: 0 }; l.gl = l.gl || { s: 14, color: '#ffffff', a: 0 };
        f.push(h('div', { class: 'cc-sub' }, h('b', {}, 'Shadow'), row(num(l.sh, 'a', 'Strength %', 0, 100), num(l.sh, 'x', 'Across', -60, 60), num(l.sh, 'y', 'Down', -60, 60), num(l.sh, 'b', 'Soft', 0, 60), colr(l.sh, 'color', 'Colour'))),
          h('div', { class: 'cc-sub' }, h('b', {}, 'Glow'), row(num(l.gl, 'a', 'Strength %', 0, 100), num(l.gl, 's', 'Size', 1, 60), colr(l.gl, 'color', 'Colour'))),
          h('div', { class: 'cc-sub' }, h('b', {}, 'Soft focus'), row(num(l, 'blur', 'Blur (0 = sharp)', 0, 60))));
      }
      return f;
    }
    function layerList() {
      const list = h('div', { class: 'cc-layers', role: 'list' });
      for (let i = c.layers.length - 1; i >= 0; i--) {
        const l = c.layers[i], label = l.name || (l.t === 'shape' ? 'Shape: ' + l.kind : l.t === 'icon' ? 'Icon: ' + l.name : l.t === 'text' ? (l.text || 'Text').slice(0, 22) : l.t === 'image' ? 'Picture ' + (isIcon(l.src) ? '(avatar)' : '') : (l.shape === 'ellipse' ? 'Circle' : 'Box'));
        list.append(h('div', { class: 'cc-lr' + (i === sel ? ' on' : '') + (l.hide ? ' off' : ''), role: 'listitem', draggable: dis ? null : 'true',
          onclick: () => { sel = i; paintAll(); },
          ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(i)); }, ondragover: (e) => e.preventDefault(),
          ondrop: (e) => { e.preventDefault(); const from = parseInt(e.dataTransfer.getData('text/plain'), 10); if (!isNaN(from) && from !== i) { c.layers.splice(i, 0, c.layers.splice(from, 1)[0]); sel = i; commit(); paintAll(); } } },
          h('span', { class: 'cc-li' }, ICON[l.t]), h('span', { class: 'cc-ln' }, label),
          h('button', { type: 'button', class: 'cc-mini', title: l.hide ? 'Show' : 'Hide', disabled: dis ? true : null, onclick: (e) => { e.stopPropagation(); l.hide = !l.hide; commit(); paintAll(); } }, l.hide ? '🙈' : '👁'),
          h('button', { type: 'button', class: 'cc-mini', title: l.lock ? 'Unlock' : 'Lock in place', disabled: dis ? true : null, onclick: (e) => { e.stopPropagation(); l.lock = !l.lock; commit(); paintAll(); } }, l.lock ? '🔒' : '🔓')));
      }
      if (!c.layers.length) list.append(h('p', { class: 'muted small' }, 'Nothing here yet. Add some text, a picture or a shape.'));
      return list;
    }
    function bgPanel() {
      const b = c.bg; b.pat = b.pat || { kind: 'none', color: '#ffffff', alpha: 30, size: 40, seed: 7 };
      const grads = [['#1b2440', '#0b1020'], ['#5b3df5', '#f0568c'], ['#0f3d2e', '#05140f'], ['#2b1055', '#0a0418'], ['#ff7b54', '#6a2c70'], ['#2193b0', '#0b3a66'], ['#a4161a', '#540b0e'], ['#f4f6fb', '#cfd8ea']];
      return h('div', { class: 'cc-bgp' },
        h('div', { class: 'cc-fields' }, h('label', { class: 'cc-f wide' }, h('span', {}, 'Card size'), h('select', { disabled: dis ? true : null, onchange: (e) => { const s2 = SIZES.find((x) => x[0] === e.target.value); if (s2) { c.w = s2[2]; c.h = s2[3]; commit(); applyZoom(); paintAll(); } } }, h('option', { value: '' }, c.w + '×' + c.h + ' (change)'), SIZES.map((s2) => h('option', { value: s2[0] }, s2[1])))),
          selc(b, 'type', 'Background', [['color', 'Solid colour'], ['gradient', 'Gradient'], ['radial', 'Glow (centre)'], ['image', 'Picture']], true), colr(b, 'c1', b.type === 'color' || b.type === 'image' ? 'Colour' : 'Colour 1'), b.type === 'gradient' || b.type === 'radial' ? colr(b, 'c2', 'Colour 2') : null, b.type === 'gradient' ? num(b, 'angle', 'Angle', 0, 360) : null,
          b.type === 'image' ? txt(b, 'url', 'Picture link (https)', 'https://...') : null, b.type === 'image' ? num(b, 'dim', 'Darken %', 0, 90) : null, b.type === 'image' ? num(b, 'blur', 'Blur', 0, 30) : null, num(b, 'vig', 'Dark edges %', 0, 90), num(b, 'grain', 'Film grain %', 0, 100)),
        h('div', { class: 'cc-hd' }, 'Quick colours'), h('div', { class: 'cc-sw' }, grads.map(([x, y]) => h('button', { type: 'button', class: 'cc-swb', disabled: dis ? true : null, style: `background:linear-gradient(135deg,${x},${y})`, 'aria-label': 'Use this gradient', onclick: () => { b.type = 'gradient'; b.c1 = x; b.c2 = y; commit(); paintAll(); } }))),
        h('div', { class: 'cc-hd' }, 'Pattern'), h('div', { class: 'cc-fields' }, selc(b.pat, 'kind', 'Pattern', PATTERNS, true), b.pat.kind !== 'none' ? colr(b.pat, 'color', 'Colour') : null, b.pat.kind !== 'none' ? num(b.pat, 'alpha', 'Strength %', 0, 100) : null, b.pat.kind !== 'none' ? num(b.pat, 'size', 'Size', 6, 200) : null, b.pat.kind !== 'none' ? num(b.pat, 'seed', 'Shuffle', 1, 9999) : null));
    }
    const TABS = [['edit', '✏️ Edit'], ['tpl', '🎨 Templates'], ['el', '⭐ Elements'], ['txt', '🔤 Text'], ['bg', '🌄 Background']];
    function tabBar() { return h('div', { class: 'cc-tabs', role: 'tablist' }, TABS.map(([k, n]) => h('button', { type: 'button', role: 'tab', class: 'cc-tab' + (tab === k ? ' on' : ''), 'aria-selected': tab === k ? 'true' : 'false', onclick: () => { tab = k; paintSide(); } }, n))); }
    function thumb(card, w) { const cv = document.createElement('canvas'); const cc = JSON.parse(JSON.stringify(card)); draw(cv, cc); cv.style.width = w + 'px'; cv.style.height = Math.round(w * cc.h / cc.w) + 'px'; return cv; }
    const mineGet = () => { try { return JSON.parse(localStorage.getItem('rexCardTpls') || '[]'); } catch (e) { return []; } };
    const mineSet = (a) => { try { localStorage.setItem('rexCardTpls', JSON.stringify(a.slice(0, 20))); } catch (e) { /* storage full */ } };
    function applyCard(src) {
      if (dis) return; if (c.layers.length && !confirm('Replace what is on the card with this? You can undo it with Ctrl+Z.')) return;
      const n = clone(src); c.w = n.w; c.h = n.h; c.bg = n.bg; c.layers = n.layers; sel = -1; commit(); paintAll();
    }
    function tplPanel() {
      const box = h('div', { class: 'cc-lib' });
      if (!DATA.templates.length) { box.append(h('p', { class: 'muted small' }, 'Loading templates…')); return box; }
      const mine = mineGet();
      box.append(h('div', { class: 'cc-hd' }, 'Your templates'), mine.length ? h('div', { class: 'cc-tg' }, mine.map((t, i) => h('div', { class: 'cc-tc' }, h('button', { type: 'button', class: 'cc-tb', disabled: dis ? true : null, onclick: () => applyCard(t.card), title: 'Use ' + t.name }, thumb(t.card, 140), h('span', {}, t.name)), h('button', { type: 'button', class: 'cc-mini', title: 'Delete', onclick: () => { if (confirm('Delete this template?')) { mine.splice(i, 1); mineSet(mine); paintSide(); } } }, '🗑')))) : h('p', { class: 'muted small' }, 'Nothing saved yet.'),
        btn('💾 Save this card as a template', () => { const n = prompt('Name your template', 'My card'); if (!n) return; mine.unshift({ name: n.slice(0, 30), card: clone(c) }); mineSet(mine); paintSide(); }));
      const kinds = [['all', 'All'], ['welcome', 'Welcome'], ['boost', 'Boost'], ['leave', 'Leave']];
      box.append(h('div', { class: 'cc-chips' }, kinds.map(([k, n]) => h('button', { type: 'button', class: 'cc-chipb' + (tplKind === k ? ' on' : ''), onclick: () => { tplKind = k; paintSide(); } }, n))));
      [['Regular', 'Regular'], ['Christmas', 'Christmas'], ['Halloween', 'Halloween'], ['Holidays', 'Eid, Diwali, Hanukkah, Holi…']].forEach(([g, label]) => {
        const list = DATA.templates.filter((t) => (t.theme || t.group) === g && (tplKind === 'all' || (t.kind || 'welcome') === tplKind));
        if (!list.length) return;
        box.append(h('div', { class: 'cc-hd' }, label + ' (' + list.length + ')'));
        box.append(h('div', { class: 'cc-tg' }, list.map((t) => h('button', { type: 'button', class: 'cc-tb', disabled: dis ? true : null, onclick: () => applyCard(t.card), title: t.desc }, thumb(t.card, 140), h('span', {}, t.name)))));
      });
      return box;
    }
    function elPanel() {
      const box = h('div', { class: 'cc-lib' });
      if (!DATA.shapes) { box.append(h('p', { class: 'muted small' }, 'Loading…')); return box; }
      const q = h('input', { type: 'search', placeholder: 'Search shapes and icons', value: tplQ, class: 'cc-q', oninput: (e) => { tplQ = e.target.value.toLowerCase(); paintGrid(); } });
      const grid = h('div', {}); box.append(q, grid);
      function paintGrid() {
        grid.replaceChildren();
        const groups = {}; Object.keys(DATA.shapes).forEach((k) => { const sp = DATA.shapes[k]; if (tplQ && !(k + ' ' + sp.label + ' ' + sp.group).toLowerCase().includes(tplQ)) return; (groups[sp.group] = groups[sp.group] || []).push(k); });
        Object.keys(groups).forEach((g) => { grid.append(h('div', { class: 'cc-hd' }, g), h('div', { class: 'cc-eg' }, groups[g].map((k) => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'); const ar = DATA.shapes[k].ar || 1, sw = ar >= 1 ? 56 : Math.round(56 * ar), sh2 = ar >= 1 ? Math.round(56 / ar) : 56; shapeFill(x, k, (64 - sw) / 2, (64 - sh2) / 2, sw, sh2, DATA.shapes[k].da, DATA.shapes[k].db, false); return h('button', { type: 'button', class: 'cc-eb', title: DATA.shapes[k].label || k, disabled: dis ? true : null, onclick: () => add('shape', k) }, cv); })));  });
        const ics = DATA.icons.filter((k) => !tplQ || k.includes(tplQ));
        if (ics.length) grid.append(h('div', { class: 'cc-hd' }, 'Rex icons'), h('div', { class: 'cc-eg' }, ics.map((k) => h('button', { type: 'button', class: 'cc-eb', title: k.replace(/_/g, ' '), disabled: dis ? true : null, onclick: () => add('icon', k) }, h('img', { src: '/img/emoji/rexf_' + k + '.svg', alt: k, loading: 'lazy' })))));
        grid.append(h('div', { class: 'cc-hd' }, 'Basics'), h('div', { class: 'cc-row' }, btn('▭ Box', () => add('rect')), btn('⬤ Circle', () => add('ellipse')), btn('🖼️ Picture', () => add('image'))));
      }
      paintGrid(); return box;
    }
    const VARS = [['{user.name}', 'Their name'], ['{user}', 'Mention'], ['{server}', 'Server name'], ['{member_number}', 'Member number'], ['{server.members}', 'Member count'], ['{target.name}', 'Second person'], ['{date}', 'Date']];
    const PRESETS = [['Title', { text: 'Your title', size: 72, bold: true, font: 'poppins' }], ['Subtitle', { text: 'A short line about it', size: 30, bold: false, font: 'sans', color: '#c9d3ea' }], ['Big number', { text: '#{member_number}', size: 120, bold: false, font: 'bebas' }], ['Script', { text: 'Welcome {user.name}', size: 64, bold: false, font: 'pacifico' }], ['Gold', { text: 'Welcome {user.name}', size: 64, bold: true, font: 'playfair', color: '#fff1b8', g2: '#c9a94b', gang: 90 }], ['Neon', { text: 'WELCOME', size: 64, bold: false, font: 'bebas', color: '#ff2bd6', gl: { s: 14, color: '#ff2bd6', a: 70 }, ls: 4 }], ['Spooky', { text: 'Welcome {user.name}', size: 64, bold: false, font: 'creepster', color: '#ff8a1f', sh: { x: 3, y: 5, b: 8, color: '#000000', a: 60 } }], ['Christmas', { text: 'Merry Christmas {user.name}!', size: 60, bold: true, font: 'xmas', color: '#ffffff', sh: { x: 3, y: 5, b: 8, color: '#000000', a: 50 } }]];
    function txtPanel() {
      const l = c.layers[sel];
      return h('div', { class: 'cc-lib' }, h('div', { class: 'cc-hd' }, 'Add text'), h('div', { class: 'cc-chips' }, PRESETS.map(([n, o2]) => h('button', { type: 'button', class: 'cc-chip', disabled: dis ? true : null, onclick: () => { add('text'); Object.assign(c.layers[sel], clone(o2)); commit(); paintAll(); } }, n))),
        h('div', { class: 'cc-hd' }, 'Insert a variable' + (l && l.t === 'text' ? '' : ' (select a text first)')), h('div', { class: 'cc-chips' }, VARS.map(([v, n]) => h('button', { type: 'button', class: 'cc-chip', title: n, disabled: dis || !(l && l.t === 'text') ? true : null, onclick: () => { l.text = (l.text || '') + (l.text ? ' ' : '') + v; commit(); paintAll(); } }, v))),
        h('p', { class: 'muted small' }, 'Variables are filled in for each person when the card is sent. A picture set to {user_icon} shows their avatar.'));
    }
    function paintSide() {
      fieldRefs.length = 0; const l = c.layers[sel];
      if (tab !== 'edit') { side.replaceChildren(tabBar(), tab === 'tpl' ? tplPanel() : tab === 'el' ? elPanel() : tab === 'txt' ? txtPanel() : bgPanel()); return; }
      side.replaceChildren(tabBar(), h('div', { class: 'cc-hd' }, 'Layers', h('span', { class: 'muted small' }, ' (top first, drag to reorder)')), layerList(),
        l ? h('div', { class: 'cc-props' }, h('div', { class: 'cc-hd' }, ICON[l.t] + ' ' + NAME[l.t] + ' settings'),
          h('div', { class: 'cc-fields' }, txtName(l)), row(num(l, 'x', 'X', -2000, 4000), num(l, 'y', 'Y', -2000, 4000), l.t === 'text' ? null : num(l, 'w', 'Width', 1, 2000), l.t === 'text' ? null : num(l, 'h', 'Height', 1, 2000), num(l, 'rot', 'Turn °', -180, 180), num(l, 'op', 'Fade %', 0, 100)),
          ...propsFor(l), h('div', { class: 'cc-row' }, btn('Copy', dupe, '', 'Duplicate (Ctrl+D)'), btn('Delete', del, 'bad', 'Delete (Del)'), btn('▲ Forward', () => order(1)), btn('▼ Back', () => order(-1)))) : h('p', { class: 'muted small cc-hint' }, 'Click something on the card to edit it. Drag to move, use the dots to resize, the top dot to turn it. Use the tabs above for templates, shapes, icons, text styles and the background.'));
    }
    const txtName = (l) => h('label', { class: 'cc-f wide' }, h('span', {}, 'Layer name (optional)'), h('input', { type: 'text', maxlength: 30, value: l.name || '', disabled: dis ? true : null, oninput: (e) => { l.name = e.target.value; }, onchange: () => { commit(); paintSide(); } }));
    function paintBar() {
      const zl = h('span', { class: 'cc-zl' }, '100%');
      bar.replaceChildren(btn('+ Text', () => add('text')), btn('+ Picture', () => add('image')), btn('⭐ Elements', () => { tab = 'el'; paintSide(); }), btn('🎨 Templates', () => { tab = 'tpl'; paintSide(); }), h('span', { class: 'cc-sp' }),
        btn('↶', () => { if (hi > 0) restore(hi - 1); }, '', 'Undo (Ctrl+Z)'), btn('↷', () => { if (hi < hist.length - 1) restore(hi + 1); }, '', 'Redo (Ctrl+Y)'), h('span', { class: 'cc-sp' }),
        h('span', { class: 'cc-al' }, btn('⇤', () => alignTo('l'), '', 'Align left'), btn('↔', () => alignTo('c'), '', 'Centre across'), btn('⇥', () => alignTo('r'), '', 'Align right'), btn('⤒', () => alignTo('t'), '', 'Align top'), btn('↕', () => alignTo('m'), '', 'Centre down'), btn('⤓', () => alignTo('b'), '', 'Align bottom')),
        h('span', { class: 'cc-sp' }), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => setZoom(zoom / 1.2), title: 'Zoom out' }, '−'), zl, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => setZoom(zoom * 1.2), title: 'Zoom in' }, '+'), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { fit = true; applyZoom(); } }, 'Fit'), h('button', { type: 'button', class: 'btn ghost sm', title: 'Full screen', onclick: () => { wrap.classList.toggle('cc-full'); document.body.classList.toggle('cc-noscroll', wrap.classList.contains('cc-full')); fit = true; setTimeout(applyZoom, 30); } }, '⛶'));
      if (dis) bar.querySelectorAll('button').forEach((b) => { if (!b.textContent.match(/[−+⛶]|Fit/)) b.disabled = true; });
    }
    function paintAll() { paintSide(); redraw(); applyZoom(); }

    paintBar(); paintAll();
    if (!c.layers.length && !dis) { const a = LAYER.image(), t = LAYER.text(); c.layers.push(a, t); hist[0] = clone(c); o.onchange(c); paintAll(); }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (fit && wrap.isConnected) applyZoom(); }) : null; if (ro) ro.observe(stage);
    setTimeout(applyZoom, 0);
    return wrap;
  }
  return { editor, normalise, draw };
})();
