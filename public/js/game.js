'use strict';
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('profile');
  if (REX.blocked) return;
  const gid = new URLSearchParams(location.search).get('gid') || '';
  if (!me) return app.replaceChildren(stateScreen('Log in first', 'Log in with Discord to open the game control room.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')));
  let info;
  try { info = await api('/api/developer/game?gid=' + encodeURIComponent(gid)); } catch (e) {
    return app.replaceChildren(stateScreen('Cannot open this game', e.message || 'You need developer access, admin in that server, and a link on the Developer page.', h('a', { class: 'btn', href: '/developer' }, 'Developer page')));
  }
  const G = info.game, ACTS = info.actions;
  let theme = info.theme, live = { servers: [] }, tab = 'servers', openJob = null, query = '';
  const avatars = {}; const logs = [];
  const FONTS = { modern: ["'Figtree', system-ui, sans-serif", 'Figtree:wght@500;700'], blocky: ["'Lilita One', 'Figtree', sans-serif", 'Lilita+One'], pixel: ["'Press Start 2P', monospace", 'Press+Start+2P'], rounded: ["'Fredoka', 'Figtree', sans-serif", 'Fredoka:wght@500;700'], serif: ["'Fraunces', Georgia, serif", 'Fraunces:wght@600;700'], mono: ["'JetBrains Mono', monospace", 'JetBrains+Mono:wght@500;700'] };
  const root = h('div', { class: 'gm' });
  const view = h('div', { class: 'gm-in' });
  const logBox = h('div', { class: 'log', hidden: true });
  app.replaceChildren(root);

  // ---------- look: colours come from the saved style, or from the game's own icon
  function shade(hex, l, sat) { // hex -> hsl tweak
    let r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hh = 0, s = 0, ll = (mx + mn) / 2;
    if (mx !== mn) { const d = mx - mn; s = ll > .5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; }
    s = sat == null ? s : sat; const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return (t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
    const c = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
    return '#' + c(f(hh + 1 / 3)) + c(f(hh)) + c(f(hh - 1 / 3));
  }
  function fromIcon(url) {
    return new Promise((res) => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { try {
        const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 32, 32);
        const d = x.getImageData(0, 0, 32, 32).data; let best = null, score = -1;
        for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, sc = sat * (mx / 255) * (mx > 60 ? 1 : 0.2); if (sc > score) { score = sc; best = [r, g, b]; } }
        if (!best) return res(null);
        const hex = '#' + best.map((v) => v.toString(16).padStart(2, '0')).join('');
        res({ accent: shade(hex, 0.55, Math.max(0.6, 0)), bg: shade(hex, 0.07, 0.3), panel: shade(hex, 0.12, 0.28), text: '#f3f5f8' });
      } catch (e) { res(null); } };
      im.onerror = () => res(null); im.src = url;
    });
  }
  async function applyTheme() {
    let t = Object.assign({}, theme);
    if (t.mode === 'auto' && G.icon) { const p = await fromIcon(G.icon); if (p) Object.assign(t, p); }
    const f = FONTS[t.font] || FONTS.modern;
    if (t.font !== 'modern' || !document.getElementById('gmfont')) {
      let l = document.getElementById('gmfont'); if (!l) { l = document.createElement('link'); l.id = 'gmfont'; l.rel = 'stylesheet'; document.head.append(l); }
      l.href = 'https://fonts.googleapis.com/css2?family=' + f[1] + '&display=swap';
    }
    root.style.setProperty('--a', t.accent); root.style.setProperty('--bg', t.bg); root.style.setProperty('--pn', t.panel); root.style.setProperty('--tx', t.text);
    root.style.setProperty('--r', t.radius + 'px'); root.style.setProperty('--ff', f[0]); root.classList.toggle('pixel', t.font === 'pixel');
    return t;
  }

  // ---------- helpers
  const dur = (s) => { s = Math.max(0, s | 0); const h_ = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h_ ? h_ + 'h ' + m + 'm' : m + 'm'; };
  async function ensureAvatars(ids) {
    const need = ids.filter((i) => !(i in avatars)).slice(0, 60); if (!need.length) return;
    need.forEach((i) => { avatars[i] = ''; });
    try { Object.assign(avatars, (await api('/api/developer/game/avatars?ids=' + need.join(','))).avatars); } catch (e) { /* no pictures is fine */ }
  }
  const face = (id) => h('img', { src: avatars[id] || 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2248%22 height=%2248%22%3E%3Crect width=%2248%22 height=%2248%22 fill=%22%23666%22/%3E%3C/svg%3E', alt: '', loading: 'lazy', width: 48, height: 48 });
  const actLabel = (a) => (a.label || a.name);
  function addLog(title, ok, data) {
    logs.unshift({ title, ok, data, t: new Date() }); logs.length = Math.min(logs.length, 12);
    logBox.hidden = false;
    logBox.replaceChildren(h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Results'), h('button', { class: 'b alt sm', type: 'button', onclick: () => { logBox.hidden = true; } }, 'Hide')),
      ...logs.map((l) => h('div', { style: 'margin-top:8px' }, h('span', { class: l.ok ? 'ok' : 'no' }, l.ok ? 'Done' : 'Failed'), ' ' + l.title, l.data ? h('pre', {}, l.data) : null)));
  }
  async function run(action, args, job, label) {
    const a = ACTS.find((x) => x.name === action);
    if (['kick_all', 'shutdown_server'].includes(action) && !confirm((action === 'kick_all' ? 'Kick everyone in' : 'Shut down') + (job === '*' ? ' ALL servers' : ' this server') + '?')) return;
    try {
      const r = await api('/api/developer/test', { method: 'POST', body: { gid, action, args, job: job || '' } });
      addLog((label || (a && actLabel(a)) || action), !!r.ok, r.ok ? (r.data ? JSON.stringify(r.data, null, 1) : '') : (r.error || 'No answer'));
      return r;
    } catch (e) { addLog(label || action, false, e.message); }
  }
  const players = () => live.servers.flatMap((s) => s.players.map((p) => ({ id: String(p[0]), name: p[1], job: s.job })));
  const perPlayer = ACTS.filter((a) => a.params.some((p) => p.type === 'player'));
  const perServer = ACTS.filter((a) => !a.params.some((p) => p.type === 'player'));

  // an action form: inputs for each parameter, a Run button
  function form(a, job, fixedPlayer, datalistId) {
    const inputs = a.params.map((p, i) => {
      if (p.type === 'player' && fixedPlayer && i === a.params.findIndex((q) => q.type === 'player')) return null;
      return h('input', { type: p.type === 'number' ? 'number' : 'text', placeholder: p.label || p.k, 'data-k': p.k, 'aria-label': p.label || p.k, list: p.type === 'player' ? datalistId : null, style: 'width:150px' });
    }).filter(Boolean);
    const btn = h('button', { class: 'b sm', type: 'button', onclick: async () => {
      const args = {}; inputs.forEach((i) => { if (i.value !== '') args[i.dataset.k] = i.value; });
      if (fixedPlayer) args[a.params.find((q) => q.type === 'player').k] = fixedPlayer;
      btn.disabled = true; await run(a.name, args, job); btn.disabled = false; } }, actLabel(a));
    return h('div', { class: 'row', title: a.description || '' }, ...inputs, btn);
  }

  function playerRow(p, showServer) {
    const more = h('div', { class: 'more', hidden: true });
    const stat = h('input', { type: 'number', placeholder: 'Amount', style: 'width:100px' });
    const row = h('div', { class: 'pl' }, face(p.id),
      h('div', { class: 'grow' }, h('b', {}, p.name), h('div', { class: 'mut' }, 'ID ' + p.id + (showServer ? ' - server ' + p.job.slice(0, 6) : ''))),
      h('div', { class: 'acts' },
        h('button', { class: 'b alt sm', type: 'button', onclick: () => run('player_info', { player: p.id }, p.job, 'Details: ' + p.name) }, 'Details'),
        h('button', { class: 'b alt sm', type: 'button', onclick: () => run('get_stats', { player: p.id }, p.job, 'Stats: ' + p.name) }, 'Stats'),
        h('button', { class: 'b alt sm', type: 'button', onclick: () => { more.hidden = !more.hidden; } }, 'More'),
        h('button', { class: 'b bad sm', type: 'button', onclick: () => { const why = prompt('Reason shown to ' + p.name + ' (optional):', ''); if (why !== null) run('kick_player', { player: p.id, reason: why }, p.job, 'Kick ' + p.name); } }, 'Kick')),
      more);
    more.append(
      h('div', { class: 'row', style: 'width:100%' }, h('span', { class: 'mut' }, info.stat), stat,
        h('button', { class: 'b sm', type: 'button', onclick: () => stat.value && run('add_stat', { player: p.id, amount: Math.abs(stat.value) }, p.job, 'Give ' + stat.value + ' to ' + p.name) }, 'Give'),
        h('button', { class: 'b alt sm', type: 'button', onclick: () => stat.value && run('add_stat', { player: p.id, amount: -Math.abs(stat.value) }, p.job, 'Take ' + stat.value + ' from ' + p.name) }, 'Take'),
        h('button', { class: 'b alt sm', type: 'button', onclick: () => stat.value !== '' && run('set_stat', { player: p.id, amount: stat.value }, p.job, 'Set ' + p.name) }, 'Set')),
      ...perPlayer.filter((a) => !['get_stats', 'add_stat', 'set_stat', 'kick_player', 'player_info'].includes(a.name)).map((a) => form(a, p.job, p.id, 'dl-' + p.job)),
      h('datalist', { id: 'dl-' + p.job }, players().filter((q) => q.job === p.job).map((q) => h('option', { value: q.name }))));
    return row;
  }

  // ---------- tabs
  function serversTab() {
    if (openJob) {
      const s = live.servers.find((x) => x.job === openJob);
      if (!s) { openJob = null; return serversTab(); }
      const ps = s.players.map((p) => ({ id: String(p[0]), name: p[1], job: s.job }));
      return h('div', { class: 'stack' },
        h('div', { class: 'row' }, h('button', { class: 'b alt sm', type: 'button', onclick: () => { openJob = null; draw(); } }, 'All servers'), h('h2', { class: 'grow' }, 'Server ' + s.job.slice(0, 8)), s.studio ? h('span', { class: 'tag' }, 'Studio test') : null),
        h('div', { class: 'card stack' }, h('b', {}, 'Whole server'), h('div', { class: 'row' }, h('span', { class: 'chip' }, ps.length + (s.max ? ' / ' + s.max : '') + ' players'), s.up ? h('span', { class: 'chip' }, 'Up ' + dur(s.up)) : null, s.ver ? h('span', { class: 'chip' }, 'Version ' + s.ver) : null),
          ...perServer.map((a) => form(a, s.job))),
        h('h3', {}, 'Players'), ps.length ? h('div', { class: 'stack' }, ps.map((p) => playerRow(p, false))) : h('div', { class: 'empty' }, 'Nobody is in this server right now.'));
    }
    return h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('div', { class: 'grow mut' }, live.servers.length ? 'Open a server to control it and its players.' : ''),
        h('button', { class: 'b alt sm', type: 'button', onclick: () => { const m = prompt('Announce to every server:'); if (m) run('announce', { message: m }, '*', 'Announce to all'); } }, 'Announce to all'),
        h('button', { class: 'b bad sm', type: 'button', onclick: () => run('kick_all', { reason: 'The game is restarting.' }, '*', 'Kick all servers') }, 'Kick everyone, everywhere')),
      live.servers.length ? h('div', { class: 'grid' }, live.servers.map((s) => h('div', { class: 'card srv' },
        h('div', { class: 'row' }, h('h3', { class: 'grow' }, 'Server ' + s.job.slice(0, 8)), s.studio ? h('span', { class: 'tag' }, 'Studio') : null),
        h('div', { class: 'stackav' }, s.players.slice(0, 7).map((p) => face(String(p[0])))),
        h('div', { class: 'bar' }, h('i', { style: 'width:' + (s.max ? Math.min(100, s.players.length / s.max * 100) : Math.min(100, s.players.length * 10)) + '%' })),
        h('div', { class: 'mut', style: 'margin:6px 0 10px' }, s.players.length + (s.max ? ' / ' + s.max : '') + ' players' + (s.up ? ' - up ' + dur(s.up) : '')),
        h('div', { class: 'row' }, h('button', { class: 'b sm', type: 'button', onclick: () => { openJob = s.job; draw(); } }, 'Open'),
          h('button', { class: 'b alt sm', type: 'button', onclick: () => { const m = prompt('Announce to this server:'); if (m) run('announce', { message: m }, s.job, 'Announce'); } }, 'Announce'),
          h('button', { class: 'b bad sm', type: 'button', onclick: () => run('shutdown_server', { reason: 'This server was shut down by a moderator.' }, s.job) }, 'Shut down'))))) :
        h('div', { class: 'empty card' }, info.on ? 'No game server is connected. Start the game (or press Play in Studio) with the Rex bridge script.' : 'The link is switched off on the Developer page.'));
  }
  function playersTab() {
    const q = query.toLowerCase(); const list = players().filter((p) => !q || p.name.toLowerCase().includes(q) || p.id.includes(q));
    const search = h('input', { type: 'search', placeholder: 'Search players', value: query, style: 'width:100%', oninput: (e) => { query = e.target.value; const pos = e.target.selectionStart; draw(); const n = view.querySelector('input[type=search]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } } });
    return h('div', { class: 'stack' }, search, h('div', { class: 'mut' }, players().length + ' players online across ' + live.servers.length + ' server' + (live.servers.length === 1 ? '' : 's')),
      list.length ? list.map((p) => playerRow(p, true)) : h('div', { class: 'empty card' }, 'No players match.'));
  }
  function controlsTab() {
    return h('div', { class: 'stack' }, h('p', { class: 'mut' }, 'Every action your game has. Pick where it runs. "Any server" sends it to the one that has the named player.'),
      ACTS.map((a) => {
        const target = h('select', {}, h('option', { value: '' }, 'Any server'), h('option', { value: '*' }, 'All servers'), live.servers.map((s) => h('option', { value: s.job }, 'Server ' + s.job.slice(0, 8) + ' (' + s.players.length + ')')));
        const inputs = a.params.map((p) => h('input', { type: p.type === 'number' ? 'number' : 'text', placeholder: p.label || p.k, 'data-k': p.k, list: p.type === 'player' ? 'dl-all' : null, style: 'width:160px' }));
        const btn = h('button', { class: 'b sm', type: 'button', onclick: async () => { const args = {}; inputs.forEach((i) => { if (i.value !== '') args[i.dataset.k] = i.value; }); btn.disabled = true; await run(a.name, args, target.value); btn.disabled = false; } }, 'Run');
        return h('div', { class: 'card stack' }, h('div', {}, h('b', {}, actLabel(a)), ' ', h('code', { class: 'mut' }, a.name), a.description ? h('div', { class: 'mut' }, a.description) : null), h('div', { class: 'row' }, target, ...inputs, btn));
      }),
      h('datalist', { id: 'dl-all' }, players().map((p) => h('option', { value: p.name }))),
      h('details', { class: 'card' }, h('summary', {}, h('b', {}, 'Show notices on screen (optional)')),
        h('p', { class: 'mut', style: 'margin:8px 0' }, 'Announce and Message use a RemoteEvent the bridge creates. Put this LocalScript in StarterPlayerScripts to show them:'),
        h('pre', { class: 'code' }, NOTICE), h('button', { class: 'b sm', type: 'button', onclick: () => navigator.clipboard.writeText(NOTICE).then(() => toast('Copied', 'ok')) }, 'Copy')),
      h('div', { class: 'card' }, h('b', {}, 'Need a control that is not here?'), h('p', { class: 'mut', style: 'margin:6px 0 10px' }, 'Describe it and Rex AI writes it, or send your game data to the Rex team. New actions appear here automatically.'), h('a', { class: 'b', href: '/developer' }, 'Make a new control')));
  }
  const NOTICE = `local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")
local ev = ReplicatedStorage:WaitForChild("RexNotice")
local gui = Instance.new("ScreenGui"); gui.Name = "RexNotice"; gui.ResetOnSpawn = false; gui.Parent = Players.LocalPlayer:WaitForChild("PlayerGui")
ev.OnClientEvent:Connect(function(msg)
	local l = Instance.new("TextLabel"); l.Size = UDim2.new(0.6, 0, 0, 44); l.Position = UDim2.new(0.2, 0, 0, 16)
	l.BackgroundColor3 = Color3.fromRGB(20, 20, 24); l.BackgroundTransparency = 0.15; l.TextColor3 = Color3.new(1, 1, 1)
	l.TextScaled = true; l.Font = Enum.Font.GothamBold; l.Text = tostring(msg); l.Parent = gui
	Instance.new("UICorner", l); task.delay(6, function() l:Destroy() end)
end)`;
  let statsData = null, statsAt = 0;
  function bars(days, key, label, fmt) {
    const max = Math.max(1, ...days.map((d) => d[key])); const W = 560, H = 120, bw = W / days.length;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H + 18}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); svg.style.width = '100%';
    days.forEach((d, i) => { const hh = Math.round(d[key] / max * H); const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('x', i * bw + 3); r.setAttribute('y', H - hh); r.setAttribute('width', bw - 6); r.setAttribute('height', Math.max(hh, d[key] ? 2 : 0)); r.setAttribute('rx', 3); r.setAttribute('fill', 'var(--a)');
      const tt = document.createElementNS('http://www.w3.org/2000/svg', 'title'); tt.textContent = d.d + ': ' + (fmt ? fmt(d[key]) : d[key]); r.append(tt); svg.append(r);
      if (i % 3 === 0 || i === days.length - 1) { const x = document.createElementNS('http://www.w3.org/2000/svg', 'text'); x.setAttribute('x', i * bw + bw / 2); x.setAttribute('y', H + 14); x.setAttribute('text-anchor', 'middle'); x.setAttribute('font-size', '10'); x.setAttribute('fill', 'currentColor'); x.setAttribute('opacity', '.6'); x.textContent = d.d.slice(5); svg.append(x); } });
    return svg;
  }
  function statsTab() {
    const box = h('div', { class: 'stack' }, h('span', { class: 'mut' }, 'Loading numbers...'));
    const draw2 = () => { const s = statsData, n = players().length;
      const tile = (v, l, sub) => h('div', { class: 'card' }, h('div', { style: 'font-size:28px;font-weight:800;color:var(--a)' }, String(v)), h('div', {}, l), sub ? h('div', { class: 'mut' }, sub) : null);
      box.replaceChildren(
        h('div', { class: 'grid' }, tile(n, 'Players in the game now', live.servers.length + ' server(s)'), tile(s.today.peak, 'Peak players today'), tile(s.avg_per_day, 'Average players per day', 'Mean of the last 14 days with activity'), tile(s.joins_7, 'Joins in the last 7 days', s.today.joins + ' today'),
          tile(fmtNum(s.robux_today), 'Robux today', 'Reported by your game'), tile(fmtNum(s.robux_7), 'Robux in 7 days', fmtNum(s.robux_14) + ' in 14 days'), G.playing != null ? tile(fmtNum(G.playing), 'Playing on Roblox right now', 'All servers, from Roblox') : null, G.visits != null ? tile(fmtNum(G.visits), 'Total visits', 'From Roblox') : null),
        h('div', { class: 'card' }, h('b', {}, 'Average players, last 14 days'), bars(s.days, 'avg', 'Average players per day')),
        h('div', { class: 'card' }, h('b', {}, 'Robux earned, last 14 days'), bars(s.days, 'robux', 'Robux per day', fmtNum)),
        h('p', { class: 'mut' }, 'Player numbers are sampled by Rex once a minute while your game has the Rex script running, so days when no server was running show zero. Robux is the price of the gamepass and developer-product sales your game saw while the Rex script was running, before Roblox\'s cut. It will not match Roblox\'s own Creator Hub numbers exactly, and sales while no server runs the script are missed.'));
    };
    if (statsData && Date.now() - statsAt < 30000) draw2();
    else api('/api/developer/game/stats?gid=' + encodeURIComponent(gid)).then((r) => { statsData = r; statsAt = Date.now(); draw2(); }).catch((e) => box.replaceChildren(h('div', { class: 'empty card' }, e.message)));
    return box;
  }
  function styleTab() {
    const t = Object.assign({}, theme);
    const col = (k, l) => h('label', { class: 'row' }, h('input', { type: 'color', value: t[k], oninput: (e) => { t[k] = e.target.value; t.mode = 'custom'; } }), l);
    const font = h('select', { onchange: (e) => { t.font = e.target.value; t.mode = 'custom'; } }, Object.keys(FONTS).map((f) => h('option', { value: f, selected: t.font === f ? true : null }, f[0].toUpperCase() + f.slice(1))));
    const rad = h('input', { type: 'range', min: 0, max: 28, value: t.radius, oninput: (e) => { t.radius = +e.target.value; } });
    const title = h('input', { type: 'text', maxlength: 60, value: t.title, placeholder: 'Page title (default: game name)', style: 'width:100%' });
    const bgimg = h('input', { type: 'checkbox', checked: t.image ? true : null, onchange: (e) => { t.image = e.target.checked; } });
    const hint = h('input', { type: 'text', maxlength: 200, placeholder: 'Optional: "dark horror", "bright candy"...', style: 'width:100%' });
    const save = async (body, msg) => { try { const r = await api('/api/developer/game/theme', { method: 'POST', body: Object.assign({ gid }, body) }); if (r.ok === false) return toast(r.message, 'bad'); theme = r.theme; await applyTheme(); drawHero(); draw(); toast(msg, 'ok'); } catch (e) { toast(e.message, 'bad'); } };
    return h('div', { class: 'card stack' }, h('p', { class: 'mut' }, 'Automatic colours come from the game\'s icon. Change anything below to make your own style.'),
      h('div', { class: 'row' }, col('accent', 'Accent'), col('bg', 'Background'), col('panel', 'Panels'), col('text', 'Text')),
      h('div', { class: 'row' }, h('label', { class: 'row' }, 'Font', font), h('label', { class: 'row' }, 'Roundness', rad), h('label', { class: 'row' }, bgimg, 'Blurred game picture')), title,
      h('div', { class: 'row' }, h('button', { class: 'b', type: 'button', onclick: () => { t.title = title.value; save({ theme: t }, 'Style saved'); } }, 'Save style'),
        h('button', { class: 'b alt', type: 'button', onclick: () => save({ op: 'reset' }, 'Back to automatic colours') }, 'Automatic colours')),
      h('div', { class: 'stack', style: 'border-top:1px dashed var(--ln);padding-top:10px' }, hint, h('button', { class: 'b alt', type: 'button', onclick: async (e) => { e.target.disabled = true; try { const r = await api('/api/developer/game/theme', { method: 'POST', body: { gid, op: 'suggest', hint: hint.value } }); if (!r.ok) toast(r.message, 'bad'); else { theme = Object.assign(r.theme, { mode: 'custom' }); await applyTheme(); draw(); toast('Try it, then press Save style on the next screen', 'ok'); } } catch (er) { toast(er.message, 'bad'); } e.target.disabled = false; } }, 'Let Rex AI suggest a look')));
  }

  const TABS = [['servers', 'Servers'], ['players', 'Players'], ['stats', 'Stats'], ['controls', 'All controls'], ['style', 'Style']];
  const heroBox = h('div', { class: 'gm-hero' });
  const body = h('div', {});
  function drawHero() {
    const n = live.servers.length, pc = players().length;
    heroBox.replaceChildren(G.thumbs && G.thumbs[0] && theme.image ? h('div', { class: 'gm-banner', style: 'background-image:url(' + G.thumbs[0] + ')' }) : null,
      h('div', { class: 'gm-head' }, G.icon ? h('img', { class: 'gm-icon', src: G.icon, alt: '' }) : h('div', { class: 'gm-icon' }),
        h('div', { class: 'grow' }, h('h1', {}, theme.title || G.name), h('div', { class: 'gm-sub' }, [G.creator ? 'by ' + G.creator : '', G.desc ? G.desc.slice(0, 120) : ''].filter(Boolean).join(' - ')),
          h('div', { class: 'gm-chips' }, h('span', { class: 'chip' }, h('i', { class: 'dot' + (n ? ' on' : '') }), n ? 'Connected' : 'Not connected'), h('span', { class: 'chip' }, h('b', {}, String(n)), ' servers'), h('span', { class: 'chip' }, h('b', {}, String(pc)), ' players in Rex'),
            G.playing != null ? h('span', { class: 'chip' }, h('b', {}, fmtNum(G.playing)), ' playing on Roblox') : null, G.visits != null ? h('span', { class: 'chip' }, h('b', {}, fmtNum(G.visits)), ' visits') : null,
            G.placeId && G.placeId !== '0' ? h('a', { class: 'chip', href: 'https://www.roblox.com/games/' + G.placeId, target: '_blank', rel: 'noopener' }, 'Open on Roblox') : null))));
  }
  function draw() {
    const tabs = h('div', { class: 'gm-tabs', role: 'tablist' }, TABS.map(([id, nm]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; draw(); } }, nm)));
    const content = tab === 'servers' ? serversTab() : tab === 'players' ? playersTab() : tab === 'stats' ? statsTab() : tab === 'controls' ? controlsTab() : styleTab();
    const keep = view.querySelector('input:focus') ? null : null;
    body.replaceChildren(tabs, content);
  }
  let busy = false;
  async function refresh(first) {
    if (busy || document.hidden && !first) return; busy = true;
    try {
      live = await api('/api/developer/game/live?gid=' + encodeURIComponent(gid));
      await ensureAvatars([...new Set(players().map((p) => p.id))]);
      drawHero();
      const a = document.activeElement;
      if (first || !(a && body.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) draw();   // never redraw while someone is typing
    } catch (e) { /* keep the last picture */ } finally { busy = false; }
  }
  root.append(h('div', { class: 'gm-bgimg', style: theme.image && G.thumbs && G.thumbs[0] ? 'background-image:url(' + G.thumbs[0] + ')' : '' }), h('div', { class: 'gm-in' }, heroBox), view, logBox);
  view.append(body);
  theme = Object.assign(theme, {}); const applied = await applyTheme(); void applied;
  drawHero(); await refresh(true);
  setInterval(() => refresh(false), 5000);
})();
