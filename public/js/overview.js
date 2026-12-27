/* Rex server overview: a grid of widgets (charts and numbers) built from the server's own activity.
   window.rexOverview.mount({ gid, guild, draft, api, go, canAdmin, tierOn, rec, layout, transcripts, onSave }) -> element
   Widgets snap to a 12-column grid. The pencil (top right) switches to edit mode: drag, resize, remove, add. Click a widget to expand it. */
(function () {
  const COLS = 12, GAP = 14, ROW = 78;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const PAL = ['#4cc9f0', '#7c83fd', '#ff6b9a', '#ffb703', '#2ee6b6', '#ff7a45', '#a78bfa', '#5ad66f'];
  const S = (tag, attrs, ...kids) => { const n = document.createElementNS(SVGNS, tag); Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k])); kids.flat().forEach((c) => { if (c != null) n.append(c.nodeType ? c : String(c)); }); return n; };
  const num = (n) => (n == null ? '-' : Number(n).toLocaleString());
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : String(n); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dur = (s) => { s = Number(s) || 0; return s < 90 ? Math.round(s) + 's' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(1).replace(/\.0$/, '') + ' h' : Math.round(s / 86400) + ' d'; };

  /* ---------------------------------------------------------------- data helpers */
  const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
  function lastDays(rec, n) {
    const by = {};
    ((rec && rec.days) || []).forEach((d) => { by[d.d] = d; });
    const out = [], base = Date.now();
    for (let i = n - 1; i >= 0; i--) { const k = dayKey(base - i * 86400000); out.push(Object.assign({ d: k }, by[k] || {})); }
    return out;
  }
  const total = (days, key) => days.reduce((a, d) => a + (Number(d[key]) || 0), 0);
  const MOD = [['ban', 'Bans', PAL[2]], ['kick', 'Kicks', PAL[5]], ['timeout', 'Timeouts', PAL[3]], ['warn', 'Warnings', PAL[0]], ['unban', 'Unbans', PAL[4]]];
  const AUTO = [['swear', 'Swearing', PAL[2]], ['link', 'Links', PAL[0]], ['spam', 'Spam', PAL[3]], ['scam', 'Scam links', PAL[5]], ['aimod', 'AI automod', PAL[6]], ['airule', 'Extra rules', PAL[1]]];

  /* ---------------------------------------------------------------- charts (plain SVG, drawn at the widget's real pixel size) */
  function axisLabels(days, W, step, y) {
    const out = [], n = days.length, bw = W / n;
    days.forEach((d, i) => {
      if (i % step !== 0 && i !== n - 1) return;
      const dt = new Date(d.d + 'T00:00:00Z');
      const label = n <= 14 ? 'SMTWTFS'[dt.getUTCDay()] : String(dt.getUTCDate());
      out.push(S('text', { x: i * bw + bw / 2, y, 'text-anchor': 'middle', class: 'ov-ax' }, label));
    });
    return out;
  }
  function bars(days, series, W, H, opt) {
    opt = opt || {};
    const padB = 18, padT = opt.labels ? 16 : 6, n = days.length, bw = W / n, gw = bw * 0.62;
    const stack = !!opt.stack;
    const max = Math.max(1, ...days.map((d) => stack ? series.reduce((a, s) => a + (Number(d[s.key]) || 0), 0) : Math.max(...series.map((s) => Number(d[s.key]) || 0))));
    const sc = (H - padB - padT) / max, svg = S('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ov-svg', role: 'img', 'aria-label': opt.label || 'Bar chart' });
    [0.5, 1].forEach((f) => { const y = padT + (H - padB - padT) * (1 - f); svg.append(S('line', { x1: 0, x2: W, y1: y, y2: y, class: 'ov-grid' })); });
    svg.append(S('text', { x: 2, y: padT - 3, class: 'ov-ax', 'text-anchor': 'start' }, short(max)));
    days.forEach((d, i) => {
      let acc = 0;
      series.forEach((s, j) => {
        const v = Number(d[s.key]) || 0; if (!v) return;
        const h = Math.max(2, v * sc);
        const sw = stack ? gw : gw / series.length - 1;
        const x = i * bw + (bw - gw) / 2 + (stack ? 0 : j * (gw / series.length));
        const y = stack ? H - padB - acc - h : H - padB - h;
        acc += h;
        const r = S('rect', { x, y, width: Math.max(2, sw), height: h, rx: Math.min(4, sw / 2), fill: s.color });
        r.append(S('title', {}, `${d.d}: ${v} ${s.label || ''}`));
        svg.append(r);
        if (opt.labels && !stack && n <= 14 && W / n > 26) svg.append(S('text', { x: x + sw / 2, y: y - 3, 'text-anchor': 'middle', class: 'ov-val' }, short(v)));
      });
    });
    axisLabels(days, W, n <= 14 ? 1 : 5, H - 4).forEach((t) => svg.append(t));
    return svg;
  }
  function line(values, W, H, color, opt) {
    opt = opt || {};
    const id = 'g' + Math.random().toString(16).slice(2, 8), pad = 8, n = values.length;
    const lo = Math.min(...values), hi = Math.max(...values), span = Math.max(1, hi - lo);
    const X = (i) => pad + (n === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (n - 1));
    const Y = (v) => H - pad - ((v - lo) / span) * (H - 2 * pad - 4) - 2;
    let d = '';
    values.forEach((v, i) => { d += (i ? ' L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); });
    const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ov-svg', role: 'img', 'aria-label': opt.label || 'Trend' });
    svg.append(S('defs', {}, S('linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 }, S('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.45 }), S('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }))));
    svg.append(S('path', { d: d + ` L${X(n - 1)} ${H} L${X(0)} ${H} Z`, fill: `url(#${id})` }));
    svg.append(S('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    svg.append(S('circle', { cx: X(n - 1), cy: Y(values[n - 1]), r: 4, fill: color, stroke: 'var(--plate)', 'stroke-width': 2 }));
    return svg;
  }
  function donut(slices, size, center) {
    const tot = slices.reduce((a, s) => a + s.value, 0) || 1, r = size / 2 - 12, C = 2 * Math.PI * r;
    const svg = S('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'ov-svg ov-donut', role: 'img', 'aria-label': center.small });
    svg.append(S('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'rgba(255,255,255,.07)', 'stroke-width': 18 }));
    let off = 0;
    slices.forEach((s) => {
      if (!s.value) return;
      const len = (s.value / tot) * C;
      const c = S('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: s.color, 'stroke-width': 18, 'stroke-dasharray': `${Math.max(0, len - 3)} ${C - Math.max(0, len - 3)}`, 'stroke-dashoffset': -off, transform: `rotate(-90 ${size / 2} ${size / 2})` });
      c.append(S('title', {}, `${s.label}: ${s.value}`));
      svg.append(c); off += len;
    });
    svg.append(S('text', { x: size / 2, y: size / 2 + 2, 'text-anchor': 'middle', class: 'ov-donut-n' }, center.big), S('text', { x: size / 2, y: size / 2 + 20, 'text-anchor': 'middle', class: 'ov-ax' }, center.small));
    return svg;
  }
  function ring(frac, size, color, label) {
    const r = size / 2 - 9, C = 2 * Math.PI * r, f = clamp(frac, 0, 1);
    return S('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'ov-svg', role: 'img', 'aria-label': label },
      S('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'rgba(255,255,255,.08)', 'stroke-width': 11 }),
      S('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: color, 'stroke-width': 11, 'stroke-linecap': 'round', 'stroke-dasharray': `${f * C} ${C}`, transform: `rotate(-90 ${size / 2} ${size / 2})` }));
  }
  function hbars(rows, color) {
    const mx = Math.max(1, ...rows.map((r) => r.value));
    return h('div', { class: 'ov-hb' }, rows.map((r, i) => h('div', { class: 'ov-hb-row' },
      h('span', { class: 'ov-hb-l' }, r.label), h('div', { class: 'ov-hb-t' }, h('i', { style: `width:${Math.max(3, (r.value / mx) * 100)}%;background:${r.color || color || PAL[i % PAL.length]}` })), h('b', {}, num(r.value)))));
  }
  const legend = (slices) => h('ul', { class: 'ov-leg' }, slices.map((s) => h('li', {}, h('i', { style: 'background:' + s.color }), h('span', {}, s.label), h('b', {}, num(s.value)))));
  const empty = (msg) => h('div', { class: 'ov-empty' }, msg);
  const stat = (big, sub, delta) => h('div', { class: 'ov-stat' }, h('b', {}, big), h('span', {}, sub), delta != null ? h('em', { class: delta >= 0 ? 'up' : 'down' }, (delta >= 0 ? '+' : '') + num(delta)) : null);
  const kv = (rows) => h('dl', { class: 'ov-kv' }, rows.map((r) => [h('dt', {}, r[0]), h('dd', {}, r[1])]));
  const COLLECT = 'Counting starts when Rex first reports here. Numbers fill in as your server is used.';

  /* ---------------------------------------------------------------- widgets */
  const st = (c) => (c.rec && c.rec.state) || {};
  const WIDGETS = {
    welcome: { title: 'Get started', icon: 'bolt', color: PAL[0], w: 8, h: 3, minW: 4, minH: 2, link: 'quicksetup', d: 'First steps for a new server. It goes away on its own once most things are set up.',
      used: (c) => !!c.guild.fresh || c.checks.filter((x) => x.on).length < 4,
      render(c) {
        const todo = c.checks.filter((x) => !x.on), steps = [['Logs', 'Know who did what: pick a mod log channel.'], ['Protection', 'Stop spam and unwanted links.'], ['Welcome messages', 'Greet new members.'], ['Verification', 'Keep bots and raiders out.'], ['Tickets', 'Let members ask staff for help.']];
        const pick = steps.map(([n, t]) => [c.checks.find((x) => x.name === n), t]).filter(([x]) => x && !x.on).slice(0, c.big ? 5 : 3);
        return h('div', { class: 'ov-split' },
          h('div', { class: 'ov-next', style: 'max-width:260px' }, h('b', { style: 'font-size:18px;color:var(--ice)' }, 'Welcome to Rex'), h('span', {}, 'Quick setup builds roles, channels and messages from a preset in a minute.'),
            h('button', { type: 'button', class: 'btn sm', onclick: (e) => { e.stopPropagation(); c.go('quicksetup'); } }, 'Start Quick setup')),
          h('ul', { class: 'ov-feed', style: 'flex:1' }, pick.length ? pick.map(([x, t]) => h('li', {}, h('span', { class: 'ov-dot', style: 'background:' + c.color }), h('span', {}, h('b', {}, x.name), ' ' + t), h('button', { type: 'button', class: 'ov-link', onclick: (e) => { e.stopPropagation(); c.go(x.sec); } }, 'Set up'))) : [h('li', {}, h('span', {}, todo.length + ' more modules to explore in the Modules tab.'))]));
      } },
    members: { title: 'Members', icon: 'users', color: PAL[0], w: 4, h: 3, minW: 3, minH: 2, link: null, d: 'Member count and how it has moved.',
      used: () => true,
      render(c) {
        const days = lastDays(c.rec, c.big ? 30 : 14), mem = days.map((d) => d.members).filter((x) => x > 0);
        const now = c.guild.member_count || st(c).members || 0;
        const base = mem.length > 1 ? mem[Math.max(0, mem.length - 8)] : null;
        const delta = base != null ? now - base : (total(days.slice(-7), 'join') - total(days.slice(-7), 'leave')) || null;
        const wrap = h('div', { class: 'ov-col' }, stat(num(now), 'members', delta));
        if (mem.length > 1) wrap.append(h('div', { class: 'ov-fill' }, line(mem, c.W, Math.max(40, c.H - 66), c.color, { label: 'Members over time' })));
        else wrap.append(h('div', { class: 'ov-fill' }, empty('A growth line appears after a couple of days of data.')));
        if (c.big) wrap.append(kv([['Humans / bots', num(st(c).humans != null ? st(c).humans : '-') + ' / ' + num(st(c).bots != null ? st(c).bots : '-')], ['Joined this month', num(total(days, 'join'))], ['Left this month', num(total(days, 'leave'))], ['Server created', fmtDate(c.guild.created)]]));
        return wrap;
      } },
    activity: { title: 'Messages', icon: 'chart', color: PAL[1], w: 8, h: 3, minW: 4, minH: 2, link: 'analytics', d: 'Messages sent per day.',
      used: () => true,
      render(c) {
        const days = lastDays(c.rec, c.big ? 30 : 14), tw = total(days.slice(-7), 'msg'), lw = total(days.slice(-14, -7), 'msg');
        const pct = lw > 0 ? Math.round(((tw - lw) / lw) * 100) : null;
        const best = days.reduce((a, d) => ((d.msg || 0) > (a.msg || 0) ? d : a), days[0]);
        const top = h('div', { class: 'ov-row' }, stat(num(tw), 'this week', null), pct != null ? h('span', { class: 'ov-chip ' + (pct >= 0 ? 'up' : 'down') }, (pct >= 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '% vs last week') : null, c.big ? h('span', { class: 'ov-chip' }, 'Busiest: ' + best.d + ' (' + num(best.msg || 0) + ')') : null);
        if (!total(days, 'msg')) return h('div', { class: 'ov-col' }, top, h('div', { class: 'ov-fill' }, empty(COLLECT)));
        return h('div', { class: 'ov-col' }, top, h('div', { class: 'ov-fill' }, bars(days, [{ key: 'msg', color: c.color, label: 'messages' }], c.W, Math.max(60, c.H - 56), { labels: true, label: 'Messages per day' })));
      } },
    joinleave: { title: 'Joins and leaves', icon: 'wave', color: PAL[4], w: 4, h: 3, minW: 3, minH: 2, link: 'welcome', d: 'Who arrived and who left each day.',
      used: () => true,
      render(c) {
        const days = lastDays(c.rec, c.big ? 30 : 14), j = total(days, 'join'), l = total(days, 'leave');
        const top = h('div', { class: 'ov-row' }, h('span', { class: 'ov-chip up' }, '+' + num(j) + ' joined'), h('span', { class: 'ov-chip down' }, '-' + num(l) + ' left'));
        if (!j && !l) return h('div', { class: 'ov-col' }, top, h('div', { class: 'ov-fill' }, empty(COLLECT)));
        return h('div', { class: 'ov-col' }, top, h('div', { class: 'ov-fill' }, bars(days, [{ key: 'join', color: PAL[4], label: 'joined' }, { key: 'leave', color: PAL[2], label: 'left' }], c.W, Math.max(50, c.H - 46), { label: 'Joins and leaves' })));
      } },
    modpie: { title: 'Moderation', icon: 'shield', color: PAL[2], w: 4, h: 4, minW: 3, minH: 3, link: 'logs', d: 'Bans, kicks, timeouts and warnings in the last 30 days.',
      used: (c) => total(lastDays(c.rec, 30), 'ban') + total(lastDays(c.rec, 30), 'kick') + total(lastDays(c.rec, 30), 'timeout') + total(lastDays(c.rec, 30), 'warn') > 0,
      render(c) {
        const days = lastDays(c.rec, 30), slices = MOD.map(([k, l, col]) => ({ label: l, value: total(days, k), color: col })), tot = slices.reduce((a, s) => a + s.value, 0);
        if (!tot) return empty('No moderation actions in the last 30 days.');
        const wide = c.W > 380, rows = slices.filter((x) => x.value || c.big).length;
        const size = clamp(wide ? Math.min(c.H - 8, c.W * 0.5) : Math.min(c.H - rows * 24 - 14, c.W * 0.8), 90, 260);
        return h('div', { class: wide ? 'ov-split' : 'ov-col ov-center' }, donut(slices, size, { big: num(tot), small: 'last 30 days' }), legend(slices.filter((s) => s.value || c.big)));
      } },
    automod: { title: 'Auto-moderation', icon: 'bolt', color: PAL[3], w: 4, h: 4, minW: 3, minH: 3, link: 'protection', d: 'Messages Rex removed on its own, by reason.',
      used: (c) => AUTO.reduce((a, [k]) => a + total(lastDays(c.rec, 30), k), 0) > 0,
      render(c) {
        const days = lastDays(c.rec, 30), rows = AUTO.map(([k, l, col]) => ({ label: l, value: total(days, k), color: col })).filter((r) => r.value || c.big).sort((a, b) => b.value - a.value);
        const tot = rows.reduce((a, r) => a + r.value, 0);
        if (!tot) return empty('Nothing blocked in the last 30 days.');
        return h('div', { class: 'ov-col' }, stat(num(tot), 'blocked in 30 days'), h('div', { class: 'ov-fill ov-scroll' }, hbars(rows.slice(0, c.big ? 8 : 6))));
      } },
    tickets: { title: 'Tickets', icon: 'ticket', color: PAL[5], w: 4, h: 4, minW: 3, minH: 3, link: 'tickets', d: 'Opened, still open, closed and saved transcripts.',
      used: (c) => !!c.draft.ticket_category || (st(c).tickets_opened || 0) > 0,
      render(c) {
        const s = st(c), days = lastDays(c.rec, 30);
        const cols = [{ label: 'Opened', value: s.tickets_opened || 0, color: PAL[0] }, { label: 'Open now', value: s.tickets_open || 0, color: PAL[3] }, { label: 'Closed', value: s.tickets_closed || 0, color: PAL[4] }, { label: 'Transcripts', value: c.transcripts || 0, color: PAL[6] }];
        const mx = Math.max(1, ...cols.map((x) => x.value)), W = c.W, H = Math.max(80, c.H - (c.big ? 150 : 74)), bw = W / cols.length;
        const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ov-svg', role: 'img', 'aria-label': 'Tickets' });
        cols.forEach((x, i) => {
          const bh = Math.max(3, (x.value / mx) * (H - 40)), bx = i * bw + bw * 0.2, bww = bw * 0.6;
          svg.append(S('rect', { x: bx, y: H - 22 - bh, width: bww, height: bh, rx: 6, fill: x.color }), S('text', { x: bx + bww / 2, y: H - 26 - bh, 'text-anchor': 'middle', class: 'ov-val' }, short(x.value)), S('text', { x: bx + bww / 2, y: H - 6, 'text-anchor': 'middle', class: 'ov-ax' }, x.label));
        });
        const wrap = h('div', { class: 'ov-col' }, h('div', { class: 'ov-fill' }, svg), h('div', { class: 'ov-row small' }, s.tickets_first ? h('span', { class: 'ov-chip' }, 'First reply ~' + dur(s.tickets_first)) : null, s.tickets_rating ? h('span', { class: 'ov-chip' }, '★ ' + Number(s.tickets_rating).toFixed(1) + ' rating') : null));
        if (c.big) wrap.append(h('div', {}, h('h4', { class: 'ov-h4' }, 'Last 30 days'), bars(days, [{ key: 'tk_open', color: PAL[0], label: 'opened' }, { key: 'tk_close', color: PAL[4], label: 'closed' }], c.W, 110, { label: 'Tickets per day' })));
        return wrap;
      } },
    topchan: { title: 'Busiest channels', icon: 'logs', color: PAL[6], w: 4, h: 3, minW: 3, minH: 2, link: null, d: 'Where people talk most this week.',
      used: (c) => ((c.rec && c.rec.chan) || []).length > 0,
      render(c) {
        const rows = ((c.rec && c.rec.chan) || []).slice(0, c.big ? 12 : 5).map((r, i) => ({ label: '#' + r.name, value: r.n, color: PAL[(i + 6) % PAL.length] }));
        return rows.length ? h('div', { class: 'ov-fill ov-scroll' }, hbars(rows)) : empty(COLLECT);
      } },
    levels: { title: 'Top members', icon: 'star', color: PAL[3], w: 4, h: 4, minW: 3, minH: 3, link: 'levels', d: 'Highest levels on the leaderboard.',
      used: (c) => !!c.draft.levels_enabled && (st(c).level_top || []).length > 0,
      render(c) {
        const rows = (st(c).level_top || []).slice(0, c.big ? 10 : 5), mx = Math.max(1, ...rows.map((r) => r.xp || r.level));
        return h('ol', { class: 'ov-rank' }, rows.map((r, i) => h('li', {}, h('span', { class: 'ov-pos' }, i + 1), h('div', {}, h('b', {}, r.name), h('div', { class: 'ov-hb-t' }, h('i', { style: `width:${Math.max(4, ((r.xp || r.level) / mx) * 100)}%;background:${PAL[i % PAL.length]}` }))), h('em', {}, 'Lv ' + r.level))));
      } },
    aiauto: { title: 'AI automod', icon: 'shield', color: PAL[6], w: 4, h: 3, minW: 3, minH: 2, link: 'aimod', d: 'Extra rules and what the AI caught.',
      used: (c) => (st(c).rules_count || 0) > 0 || total(lastDays(c.rec, 30), 'aimod') + total(lastDays(c.rec, 30), 'airule') > 0,
      render(c) {
        const s = st(c), days = lastDays(c.rec, 30);
        const rows = [['Extra rules', num(s.rules_count || 0)], ['Live', num(s.rules_live || 0)], ['In test mode', num((s.rules_count || 0) - (s.rules_live || 0))], ['Rule hits (30d)', num(total(days, 'airule'))], ['AI catches (30d)', num(total(days, 'aimod'))]];
        return h('div', { class: 'ov-col' }, stat(num(total(days, 'airule') + total(days, 'aimod')), 'caught in 30 days'), kv(rows.slice(0, c.big ? 5 : 3)));
      } },
    recent: { title: 'Recent actions', icon: 'scroll', color: PAL[2], w: 4, h: 4, minW: 3, minH: 3, link: 'logs', d: 'The latest moderation actions.',
      used: (c) => ((c.rec && c.rec.recent) || []).length > 0,
      render(c) {
        const rows = ((c.rec && c.rec.recent) || []).slice(0, c.big ? 15 : 6);
        const ago = (t) => { const s = Date.now() / 1000 - t; return s < 90 ? 'now' : s < 5400 ? Math.round(s / 60) + 'm' : s < 172800 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; };
        return h('ul', { class: 'ov-feed' }, rows.map((r) => h('li', {}, h('span', { class: 'ov-dot', style: 'background:' + ((MOD.find((m) => m[0] === r.kind) || AUTO.find((m) => m[0] === r.kind) || [0, 0, PAL[0]])[2]) }), h('span', {}, r.text), h('time', {}, ago(r.ts)))));
      } },
    boosts: { title: 'Server boosts', icon: 'badge', color: PAL[2], w: 4, h: 2, minW: 3, minH: 2, link: null, d: 'Boost count and level.',
      used: (c) => (st(c).boosts || 0) > 0,
      render(c) {
        const b = st(c).boosts || 0, lv = st(c).boost_level || 0, need = [2, 7, 14][Math.min(lv, 2)];
        return h('div', { class: 'ov-split small' }, ring(lv >= 3 ? 1 : b / need, 74, c.color, 'Boost progress'), h('div', {}, stat(num(b), 'boosts'), h('span', { class: 'ov-chip' }, 'Level ' + lv + (lv < 3 ? ' · ' + Math.max(0, need - b) + ' to next' : ' · max'))));
      } },
    plan: { title: 'Rex plan', icon: 'crown', color: PAL[3], w: 4, h: 2, minW: 3, minH: 2, link: 'premium', d: 'Which plans this server has.',
      used: () => true,
      render(c) {
        const days = (ts) => (ts ? Math.max(0, Math.ceil((ts - Date.now() / 1000) / 86400)) : null);
        return h('div', { class: 'ov-tiers' }, ['premium', 'priority', 'ultra'].map((t) => { const x = (c.guild.tiers || {})[t] || {}; const d = days(x.expires); return h('div', { class: x.active ? 'on' : '' }, h('b', {}, TIER_LABEL[t]), h('span', {}, x.active ? (x.inherited ? 'Included' : d == null ? 'No end date' : d + ' day' + (d === 1 ? '' : 's') + ' left') : 'Off')); }));
      } },
    setup: { title: 'Setup progress', icon: 'check', color: PAL[4], w: 4, h: 3, minW: 3, minH: 2, link: 'modules', d: 'How much of Rex you have set up, and what to try next.',
      used: () => true,
      render(c) {
        const list = c.checks, on = list.filter((x) => x.on).length, off = list.filter((x) => !x.on).slice(0, c.big ? 8 : 2);
        return h('div', { class: 'ov-split small' }, h('div', { class: 'ov-ringbox' }, ring(on / Math.max(1, list.length), 84, c.color, 'Setup progress'), h('b', {}, on + '/' + list.length)),
          h('div', { class: 'ov-next' }, off.length ? [h('span', { class: 'ov-mini' }, 'Try next'), off.map((x) => h('button', { type: 'button', class: 'ov-link', onclick: (e) => { e.stopPropagation(); c.go(x.sec); } }, x.name))] : h('span', {}, 'Everything is set up.')));
      } },
    modules: { title: 'Your modules', icon: 'dash', color: PAL[0], w: 4, h: 2, minW: 3, minH: 2, link: 'modules', d: 'Shortcuts to everything you use.',
      used: () => true,
      render(c) {
        const on = c.checks.filter((x) => x.on);
        return on.length ? h('div', { class: 'ov-chips' }, on.slice(0, c.big ? 30 : 8).map((x) => h('button', { type: 'button', class: 'ov-chipb', onclick: (e) => { e.stopPropagation(); c.go(x.sec); } }, x.name))) : empty('No modules are on yet.');
      } },
  };
  const ORDER = ['welcome', 'members', 'activity', 'modpie', 'tickets', 'automod', 'joinleave', 'topchan', 'levels', 'recent', 'aiauto', 'boosts', 'plan', 'setup', 'modules'];

  /* ---------------------------------------------------------------- grid maths */
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  function autoPlace(items) {
    const placed = [];
    items.forEach((it) => {
      let spot = null;
      for (let y = 0; !spot; y++) for (let x = 0; x + it.w <= COLS; x++) { const t = { x, y, w: it.w, h: it.h }; if (!placed.some((p) => hit(t, p))) { spot = t; break; } }
      placed.push(Object.assign({}, it, { x: spot.x, y: spot.y }));
    });
    return placed;
  }
  function placeNew(items, it) {              // the first free spot, leaving every other widget where it is
    for (let y = 0; ; y++) for (let x = 0; x + it.w <= COLS; x++) { const t = { x, y, w: it.w, h: it.h }; if (!items.some((p) => hit(t, p))) return Object.assign({}, it, { x, y }); }
  }
  function pack(items, pinned) {              // gravity: everything drops to the highest free row, the item being dragged keeps its place
    const order = items.slice().sort((a, b) => (a.id === pinned ? -1 : b.id === pinned ? 1 : 0) || a.y - b.y || a.x - b.x);
    const placed = [];
    order.forEach((it) => {
      const t = Object.assign({}, it);
      if (it.id !== pinned) { t.y = 0; while (placed.some((p) => hit(t, p))) t.y++; }
      placed.push(t);
    });
    return items.map((it) => placed.find((p) => p.id === it.id));
  }

  /* ---------------------------------------------------------------- mount */
  function mount(o) {
    const { guild, draft, go } = o;
    let rec = o.rec || null, transcripts = o.transcripts || 0, saved = o.layout || null, edit = false;
    let items = [], hidden = [], backup = null;
    const root = h('div', { class: 'ov' });
    const grid = h('div', { class: 'ov-grid-box' });
    const bar = h('div', { class: 'ov-top' });
    const tray = h('div', { class: 'ov-tray', hidden: true });
    let metrics = { cw: 80, narrow: false };

    const checks = () => {
      const T = (d, k) => !!d[k];
      return [
        { name: 'Welcome messages', sec: 'welcome', on: T(draft, 'welcome_channel') }, { name: 'Logs', sec: 'logs', on: !!(draft.modlog || draft.serverlog) },
        { name: 'Verification', sec: 'verification', on: T(draft, 'verification_channel') }, { name: 'Protection', sec: 'protection', on: !!(draft.anti_spam || draft.anti_link || draft.anti_swear) },
        { name: 'Tickets', sec: 'tickets', on: T(draft, 'ticket_category') }, { name: 'Ban appeals', sec: 'appeals', on: T(draft, 'appeals_enabled') },
        { name: 'Levels', sec: 'levels', on: T(draft, 'levels_enabled') }, { name: 'Anti-raid', sec: 'guardian', on: !!(draft.guard_raid || draft.guard_betray) },
        { name: 'AI automod', sec: 'aimod', on: !!(draft['ai_automod.enabled'] || draft['ai_rules.enabled']) }, { name: 'Alerts', sec: 'alerts', on: T(draft, 'alerts_channel') },
        { name: 'Community', sec: 'community', on: !!(draft.economy_enabled || draft.games_enabled || draft.invite_tracker) },
      ];
    };
    const ctxFor = (id, W, H, big) => ({ rec, draft, guild, go, big: !!big, W, H, color: WIDGETS[id].color, checks: checks(), transcripts });
    const isUsed = (id) => { try { return !!WIDGETS[id].used(ctxFor(id, 300, 200)); } catch (e) { return false; } };

    function defaults() {
      return autoPlace(ORDER.filter(isUsed).map((id) => ({ id, w: WIDGETS[id].w, h: WIDGETS[id].h })));
    }
    function load() {
      if (saved && Array.isArray(saved.items)) {
        items = saved.items.filter((i) => WIDGETS[i.id]).map((i) => ({ id: i.id, x: clamp(i.x | 0, 0, COLS - 1), y: Math.max(0, i.y | 0), w: clamp(i.w | 0 || WIDGETS[i.id].w, WIDGETS[i.id].minW, COLS), h: clamp(i.h | 0 || WIDGETS[i.id].h, WIDGETS[i.id].minH, 8) }));
        items.forEach((i) => { i.x = Math.min(i.x, COLS - i.w); });
        items = pack(items, null);
        hidden = ORDER.filter((id) => !items.some((i) => i.id === id));
      } else { items = defaults(); hidden = ORDER.filter((id) => !items.some((i) => i.id === id)); }
    }

    /* -------- drawing */
    const cards = new Map();
    function cardFor(it) {
      let c = cards.get(it.id);
      if (c) return c;
      const w = WIDGETS[it.id];
      const body = h('div', { class: 'ov-body' });
      const el = h('section', { class: 'ovw', 'data-id': it.id, style: `--wc:${w.color}`, tabindex: 0, role: 'group', 'aria-label': w.title },
        h('header', {}, h('span', { class: 'ov-ic' }, icon(w.icon, 16)), h('h3', {}, w.title), h('span', { class: 'ov-go', 'aria-hidden': 'true' }, icon('chev', 14))),
        body,
        h('div', { class: 'ov-edit-ui' },
          h('button', { type: 'button', class: 'ov-drag', 'aria-label': 'Move ' + w.title, title: 'Drag to move' }, '⠿'),
          h('button', { type: 'button', class: 'ov-x', 'aria-label': 'Remove ' + w.title, onclick: (e) => { e.stopPropagation(); items = pack(items.filter((i) => i.id !== it.id), null); hidden.push(it.id); cards.get(it.id).el.remove(); cards.delete(it.id); layout(); drawTray(); } }, icon('close', 14)),
          h('div', { class: 'ov-mob' }, h('button', { type: 'button', 'aria-label': 'Move up', onclick: (e) => { e.stopPropagation(); nudge(it.id, -1); } }, '▲'), h('button', { type: 'button', 'aria-label': 'Move down', onclick: (e) => { e.stopPropagation(); nudge(it.id, 1); } }, '▼'), h('button', { type: 'button', 'aria-label': 'Taller or shorter', onclick: (e) => { e.stopPropagation(); const i = items.find((x) => x.id === it.id); i.h = i.h >= w.h + 2 ? w.minH : i.h + 1; items = pack(items, it.id); layout(); } }, '↕')),
          h('button', { type: 'button', class: 'ov-size', 'aria-label': 'Resize ' + w.title, title: 'Drag to resize' })));
      c = { el, body, last: '' };
      cards.set(it.id, c);
      el.addEventListener('click', () => { if (!edit) expand(it.id); });
      el.addEventListener('keydown', (e) => { if (!edit && (e.key === 'Enter' || e.key === ' ') && e.target === el) { e.preventDefault(); expand(it.id); } });
      wireDrag(c, it.id);
      return c;
    }
    function nudge(id, dir) {                 // phone editing: swap places with the neighbour above or below
      const order = items.slice().sort((a, b) => a.y - b.y || a.x - b.x), i = order.findIndex((x) => x.id === id), j = i + dir;
      if (j < 0 || j >= order.length) return;
      const a = items.find((x) => x.id === order[i].id), b = items.find((x) => x.id === order[j].id);
      [a.x, b.x] = [b.x, a.x]; [a.y, b.y] = [b.y, a.y];
      items = pack(items, null); layout();
    }
    function measure() {
      const wd = grid.clientWidth || 800;
      metrics.narrow = wd < 700;
      metrics.cw = (wd - GAP * (COLS - 1)) / COLS;
    }
    function layout() {
      measure();
      const narrow = metrics.narrow;
      root.classList.toggle('narrow', narrow);
      const order = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
      let maxY = 0;
      order.forEach((it, idx) => {
        const c = cardFor(it);
        if (!c.el.isConnected) grid.append(c.el);
        if (narrow) {
          const span = (grid.clientWidth >= 520 && it.w <= 4) ? 1 : 2;       // phones get one column, tablets two
          c.el.style.cssText = `--wc:${WIDGETS[it.id].color};grid-column:span ${span};height:${it.h * ROW + (it.h - 1) * GAP}px;order:${idx}`;
        } else {
          const left = it.x * (metrics.cw + GAP), top = it.y * (ROW + GAP), wpx = it.w * metrics.cw + (it.w - 1) * GAP, hpx = it.h * ROW + (it.h - 1) * GAP;
          c.el.style.cssText = `--wc:${WIDGETS[it.id].color};transform:translate(${left}px,${top}px);width:${wpx}px;height:${hpx}px`;
          maxY = Math.max(maxY, it.y + it.h);
        }
      });
      grid.style.height = narrow ? '' : Math.max(1, maxY) * (ROW + GAP) - GAP + (edit ? 60 : 0) + 'px';
      grid.classList.toggle('flow', narrow); grid.style.gridTemplateColumns = narrow ? (grid.clientWidth >= 520 ? '1fr 1fr' : '1fr') : '';
      grid.classList.toggle('editing', edit);
      paint();
    }
    function paint(force) {                   // redraw a widget's content when its size or the data changed
      items.forEach((it) => {
        const c = cards.get(it.id); if (!c) return;
        const W = Math.max(60, Math.round(c.body.clientWidth)), H = Math.max(40, Math.round(c.body.clientHeight));
        const key = W + 'x' + H + ':' + (c.rev || 0) + ':' + (rec ? rec.ts : 0);
        if (!force && c.last === key) return;
        c.last = key;
        try { c.body.replaceChildren(WIDGETS[it.id].render(ctxFor(it.id, W, H, false))); }
        catch (e) { console.error(e); c.body.replaceChildren(empty('This widget could not draw.')); }
      });
    }

    /* -------- drag and resize (pointer events; the handles are the only parts that block touch scrolling) */
    function wireDrag(c, id) {
      const start = (mode) => (e) => {
        if (!edit || metrics.narrow) return;
        e.preventDefault(); e.stopPropagation();
        const it = items.find((x) => x.id === id), x0 = e.clientX, y0 = e.clientY, o0 = Object.assign({}, it), W0 = WIDGETS[id];
        const step = metrics.cw + GAP, rstep = ROW + GAP;
        c.el.classList.add('dragging');
        try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
        const move = (ev) => {
          const dx = Math.round((ev.clientX - x0) / step), dy = Math.round((ev.clientY - y0) / rstep);
          const t = items.find((x) => x.id === id);
          if (mode === 'move') { t.x = clamp(o0.x + dx, 0, COLS - t.w); t.y = Math.max(0, o0.y + dy); }
          else { t.w = clamp(o0.w + dx, W0.minW, COLS - t.x); t.h = clamp(o0.h + dy, W0.minH, 8); }
          items = pack(items, id); layout();
        };
        const up = () => { c.el.classList.remove('dragging'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); items = pack(items, null); layout(); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      };
      c.el.querySelector('.ov-drag').addEventListener('pointerdown', start('move'));
      c.el.querySelector('.ov-size').addEventListener('pointerdown', start('size'));
    }

    /* -------- expand */
    function expand(id) {
      const w = WIDGETS[id];
      const body = h('div', { class: 'ov-bigbody' });
      const close = () => { back.remove(); document.removeEventListener('keydown', esc); };
      const esc = (e) => { if (e.key === 'Escape') close(); };
      const back = h('div', { class: 'ov-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': w.title, onclick: (e) => { if (e.target === back) close(); } },
        h('div', { class: 'ov-sheet', style: `--wc:${w.color}` },
          h('header', {}, h('span', { class: 'ov-ic' }, icon(w.icon, 18)), h('h3', {}, w.title), h('button', { type: 'button', class: 'ov-x2', 'aria-label': 'Close', onclick: close }, icon('close', 18))),
          h('p', { class: 'muted small' }, w.d), body,
          h('footer', {}, w.link ? h('button', { type: 'button', class: 'btn', onclick: () => { close(); go(w.link); } }, 'Open ' + w.title.toLowerCase() + ' settings') : null, h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Close'))));
      document.body.append(back); document.addEventListener('keydown', esc);
      const W = Math.min(720, window.innerWidth - 80), H = Math.min(420, Math.round(window.innerHeight * 0.5));
      body.style.minHeight = H + 'px';
      try { body.replaceChildren(w.render(ctxFor(id, W, H, true))); } catch (e) { body.replaceChildren(empty('This widget could not draw.')); }
      back.querySelector('.btn, .ov-x2').focus();
    }

    /* -------- edit mode */
    function drawBar() {
      bar.replaceChildren(
        h('div', {}, h('h2', {}, 'Overview'), h('p', { class: 'muted small' }, rec ? 'Updated ' + ago(rec.ts) + '. Click any widget to see more.' : 'Rex has not sent activity numbers yet. They appear within a few minutes of the bot running the latest version.')),
        edit ? h('div', { class: 'ov-tools' }, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { tray.hidden = !tray.hidden; drawTray(); } }, icon('plus', 14), ' Add widget'),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: autoReset }, 'Reset to automatic'), h('button', { type: 'button', class: 'btn ghost sm', onclick: cancel }, 'Cancel'), h('button', { type: 'button', class: 'btn sm', onclick: save }, 'Save layout'))
          : (o.canAdmin ? h('button', { type: 'button', class: 'ov-pencil', 'aria-label': 'Edit this page', title: 'Edit this page', onclick: enter }, icon('pencil', 18)) : null));
    }
    function ago(ts) { const s = Date.now() / 1000 - ts; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; }
    function enter() { edit = true; backup = { items: JSON.parse(JSON.stringify(items)), hidden: hidden.slice() }; drawBar(); layout(); drawTray(); }
    function cancel() { edit = false; items = backup.items; hidden = backup.hidden; tray.hidden = true; clearCards(); drawBar(); layout(); }
    function clearCards() { cards.forEach((c) => c.el.remove()); cards.clear(); }
    function autoReset() { items = defaults(); hidden = ORDER.filter((id) => !items.some((i) => i.id === id)); clearCards(); layout(); drawTray(); }
    async function save() {
      try {
        await o.api('/api/guilds/' + encodeURIComponent(o.gid) + '/overview-layout', { method: 'PUT', body: { items: items.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })) } });
        saved = { items: items.map((i) => Object.assign({}, i)) }; edit = false; tray.hidden = true; drawBar(); layout();
        if (window.toast) window.toast('Layout saved.', 'good');
      } catch (e) { if (window.toast) window.toast((e && e.message) || 'Could not save the layout.', 'bad'); }
    }
    function drawTray() {
      if (!edit || tray.hidden) { tray.hidden = true; return; }
      tray.hidden = false;
      tray.replaceChildren(h('b', {}, 'Widgets you can add'), hidden.length ? h('div', { class: 'ov-tray-list' }, hidden.map((id) => { const w = WIDGETS[id]; const u = isUsed(id); return h('button', { type: 'button', class: 'ov-tray-item', style: `--wc:${w.color}`, onclick: () => { items = items.concat([placeNew(items, { id, w: w.w, h: w.h })]); hidden = hidden.filter((x) => x !== id); clearCards(); layout(); drawTray(); } }, icon(w.icon, 16), h('span', {}, h('b', {}, w.title), h('small', {}, w.d + (u ? '' : ' (no data yet)')))); })) : h('p', { class: 'muted small' }, 'Every widget is already on the page.'));
    }

    /* -------- life cycle */
    root.append(bar, tray, grid);
    load(); drawBar();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (root.isConnected) { const before = metrics.cw; measure(); if (Math.abs(before - metrics.cw) > 0.5 || (metrics.narrow !== root.classList.contains('narrow'))) layout(); else paint(); } }) : null;
    if (ro) ro.observe(grid);
    requestAnimationFrame(() => { layout(); requestAnimationFrame(() => paint(true)); });
    root.update = (r, t) => { rec = r || rec; transcripts = t != null ? t : transcripts; if (!edit) { cards.forEach((c) => { c.rev = (c.rev || 0) + 1; }); drawBar(); paint(); } };
    root.destroy = () => { if (ro) ro.disconnect(); };
    return root;
  }
  window.rexOverview = { mount, WIDGETS, ORDER };
})();
