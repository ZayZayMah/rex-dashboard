'use strict';
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('profile');
  if (REX.blocked) return;
  if (!me) return app.replaceChildren(stateScreen('Log in first', 'Log in with Discord to use developer tools.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')));
  let st = null;
  try { st = await api('/api/developer/me'); } catch (e) { st = { state: 'none' }; }
  if (!['approved', 'owner'].includes(st.state)) return app.replaceChildren(stateScreen('Developer access needed', 'Developer tools are invite-only. Ask for access from your profile.', h('a', { class: 'btn', href: '/profile' }, 'Go to profile')));

  const body = h('div', { class: 'wrap narrow stack', style: 'padding:30px 0 60px' });
  app.replaceChildren(body);
  let servers = [], gid = localStorage.getItem('rbx_gid') || '', srv = null, script = '';
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied', 'ok'); } catch (e) { toast('Could not copy. Select the text and copy it yourself.', 'bad'); } };
  const sel = h('select', { 'aria-label': 'Server', onchange: () => { gid = sel.value; localStorage.setItem('rbx_gid', gid); load(); } });
  const main = h('div', { class: 'stack' });
  body.append(h('h1', {}, 'Roblox link'), h('p', { class: 'muted' }, 'Connect a Roblox game to a Rex server. Rex sends orders, your game script decides what they do. Needs Rex Ultra on the server.'),
    h('div', { class: 'well' }, h('label', { class: 'muted small' }, 'Server'), sel), main);

  const act = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'bad'); } };
  const post = (p, b) => api(p, { method: 'POST', body: Object.assign({ gid }, b) });

  async function load() {
    if (!gid) return main.replaceChildren(h('div', { class: 'well' }, 'Pick a server above. Only servers where you are an admin and Rex is present appear.'));
    const cur = servers.find((x) => x.id === gid);
    if (!cur || !cur.ultra) return main.replaceChildren(h('div', { class: 'well' }, 'This server needs Rex Ultra to use the Roblox link.'));
    try { srv = await api('/api/developer/server?gid=' + gid); } catch (e) { return main.replaceChildren(h('div', { class: 'well' }, e.message)); }
    draw();
  }

  function draw() {
    const parts = [];
    // link card
    const conn = srv.linked ? (srv.online ? h('span', { class: 'badge ok' }, 'Game online' + (srv.players ? ' - ' + srv.players + ' players' : '')) : h('span', { class: 'badge warn' }, 'Game not connected')) : h('span', { class: 'badge' }, 'Not linked');
    const stat = h('input', { type: 'text', value: srv.stat || 'Coins', maxlength: 30 });
    const linkBox = h('div', { class: 'well stack' }, h('h3', {}, '1. Link ', conn));
    if (!srv.linked) linkBox.append(h('p', { class: 'muted small' }, 'Creates a secret key for this server. Keep it private: anyone with it can send orders to your game script.'),
      h('button', { class: 'btn', type: 'button', onclick: async () => { await act(() => post('/api/developer/link', { op: 'create' })); load(); } }, 'Create link'));
    else linkBox.append(
      h('label', { class: 'muted small' }, 'Default money stat (leaderstats name)'), h('div', { style: 'display:flex;gap:8px' }, stat, h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await act(() => post('/api/developer/link', { op: 'stat', stat: stat.value }), 'Saved'); } }, 'Save')),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await act(() => post('/api/developer/link', { op: srv.on ? 'off' : 'on' })); load(); } }, srv.on ? 'Turn link off' : 'Turn link on'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { if (!confirm('Make a new key? The old one stops working, so you must paste the new script into your game.')) return; await act(() => post('/api/developer/link', { op: 'regenerate' }), 'New key made'); load(); } }, 'New key')),
      h('a', { class: 'btn', href: '/game?gid=' + gid }, 'Open this game\'s control room'),
      h('h3', {}, '2. Put the script in your game'),
      h('ol', { class: 'muted small' }, ['In Roblox Studio: Game Settings > Security > turn on "Allow HTTP Requests".', 'In ServerScriptService, make a new Script called RexBridge.', 'Paste the script below into it and publish. It is a Script, not a LocalScript.', 'Press Play or publish. The badge above turns green within a few seconds.'].map((t) => h('li', {}, t))),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await act(() => api('/api/developer/bridge?gid=' + gid)); if (r) copy(r.script); } }, 'Copy bridge script'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await act(() => api('/api/developer/bridge?gid=' + gid)); if (!r) return; const a = h('a', { href: URL.createObjectURL(new Blob([r.script], { type: 'text/plain' })), download: 'RexBridge.server.lua' }); document.body.append(a); a.click(); a.remove(); } }, 'Download')));
    parts.push(linkBox);
    if (srv.linked) {
      // actions
      const list = h('div', { class: 'stack' });
      (srv.actions || []).forEach((a) => {
        const out = h('pre', { class: 'muted small', style: 'white-space:pre-wrap;margin:0' });
        const inputs = (a.params || []).map((p) => h('input', { type: p.type === 'number' ? 'number' : 'text', placeholder: p.label || p.k, 'data-k': p.k, style: 'max-width:160px' }));
        list.append(h('div', { class: 'frame' }, h('b', {}, a.label || a.name), ' ', h('code', {}, a.name), a.src === 'builtin' ? h('span', { class: 'badge' }, 'built in') : null,
          h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:8px' }, inputs, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
            const args = {}; inputs.forEach((i) => { if (i.value !== '') args[i.dataset.k] = i.type === 'number' ? Number(i.value) : i.value; });
            out.textContent = 'Running...'; const r = await act(() => post('/api/developer/test', { action: a.name, args })); out.textContent = r ? JSON.stringify(r, null, 2) : 'Failed'; } }, 'Test')), out));
      });
      parts.push(h('div', { class: 'well stack' }, h('h3', {}, '3. Actions'), h('p', { class: 'muted small' }, 'These show up in the custom command builder as Roblox blocks, and in /roblox-game run.'), list));

      // files
      const files = srv.files || [];
      parts.push(h('div', { class: 'well stack' }, h('h3', {}, '4. Your files'), files.length ? files.map((f) => h('div', { class: 'frame' }, h('b', {}, f.name), ' ', h('span', { class: 'muted small' }, (f.actions || []).map((a) => a.name).join(', ')),
        h('div', { class: 'muted small' }, f.summary || ''),
        h('div', { style: 'display:flex;gap:6px;margin-top:6px;flex-wrap:wrap' },
          h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await act(() => post('/api/developer/files', { op: 'toggle', id: f.id })); load(); } }, f.on === false ? 'Turn on' : 'Turn off'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => editor(f) }, 'Edit'),
          h('button', { class: 'btn ghost', type: 'button', onclick: async () => { if (!confirm('Delete this file? You must paste the bridge script again.')) return; await act(() => post('/api/developer/files', { op: 'delete', id: f.id })); load(); } }, 'Delete')))) : h('p', { class: 'muted small' }, 'No files yet. Make one with the AI below, or import from the library.'),
        h('p', { class: 'muted small' }, 'After you add, change or remove a file, copy the bridge script again and paste it over the old one in Studio, because the handlers live inside it.'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => editor(null) }, 'Write a file by hand')));

      // library
      const lib = h('div', { class: 'stack' }, h('span', { class: 'spin' }));
      api('/api/developer/library').then((r) => { lib.replaceChildren(...(r.files.length ? r.files.map((f) => h('div', { class: 'frame', style: 'display:flex;gap:10px;align-items:center' }, h('div', { class: 'grow' }, h('b', {}, f.name), h('div', { class: 'muted small' }, f.summary)),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await act(() => post('/api/developer/files', { op: 'import', slug: f.slug }), 'Added'); load(); } }, 'Add'))) : [h('p', { class: 'muted small' }, 'The library is empty.')])); }).catch(() => lib.replaceChildren(h('p', { class: 'muted small' }, 'Could not load the library.')));
      parts.push(h('div', { class: 'well stack' }, h('h3', {}, 'Ready-made files'), lib));

      // AI
      const prompt = h('textarea', { maxlength: 1200, placeholder: 'e.g. A command to give a player gems, and one to set their walk speed.' });
      const scan = h('textarea', { placeholder: 'Optional: paste the scanner output here so the AI knows your game.', style: 'min-height:70px' });
      const res = h('div', { class: 'stack' });
      const askBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
        askBtn.disabled = true; res.replaceChildren(h('span', { class: 'spin' }));
        const r = await act(() => post('/api/developer/ai', { prompt: prompt.value, scan: scan.value })); askBtn.disabled = false;
        if (!r) return res.replaceChildren();
        if (!r.ok) { res.replaceChildren(h('div', { class: 'frame' }, r.message || r.why || 'The AI could not make this.')); if (r.fallback || r.why) fallback.open = true; return; }
        const d = r.file || r.draft || r;
        res.replaceChildren(h('div', { class: 'frame stack' }, h('b', {}, d.name), h('div', { class: 'muted small' }, d.summary), h('pre', { class: 'code', style: 'overflow:auto;max-height:260px' }, d.luau || ''),
          (r.notes || d.notes || []).map((n) => h('div', { class: 'muted small' }, '- ' + n)),
          h('p', { class: 'muted small' }, 'Read the code before you save it. It runs in your game.'),
          h('button', { class: 'btn', type: 'button', onclick: async () => { await act(() => post('/api/developer/files', { op: 'save', file: Object.assign({}, d, { src: 'ai', on: true }) }), 'Saved. Copy the bridge script again.'); load(); } }, 'Save this file')));
      } }, 'Make it with AI');
      parts.push(h('div', { class: 'well stack' }, h('h3', {}, 'Describe it, Rex AI writes it'), prompt, scan, askBtn, res));

      // fallback
      const desc = h('textarea', { maxlength: 1500, placeholder: 'What does your game do? What should Rex be able to control?' });
      const want = h('input', { type: 'text', maxlength: 600, placeholder: 'What do you want added? (short)' });
      const scanOut = h('textarea', { placeholder: 'Paste what the scanner printed here', style: 'min-height:90px' });
      const fallback = h('details', { class: 'well' }, h('summary', {}, h('b', {}, 'AI not working? Ask the Rex team')),
        h('div', { class: 'stack', style: 'margin-top:10px' },
          h('p', { class: 'muted small' }, 'Run the scanner in Studio command bar or a Script, copy what it prints between the REX SCAN lines, paste it here with a description. A Rex owner adds a ready file for you.'),
          h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await act(() => api('/api/developer/scanner')); if (r) copy(r.script); } }, 'Copy scanner script'),
          scanOut, desc, want,
          h('button', { class: 'btn', type: 'button', onclick: async () => { await act(() => post('/api/developer/help', { description: desc.value, scan: scanOut.value, want: want.value }), 'Sent to the Rex team'); } }, 'Send request')));
      parts.push(fallback);
    }
    main.replaceChildren(...parts);
  }

  function editor(f) {
    const file = f ? JSON.parse(JSON.stringify(f)) : { id: '', name: '', summary: '', actions: [{ name: '', label: '', description: '', params: [{ k: 'player', label: 'Player', type: 'player' }] }], luau: 'Handlers.my_action = function(a)\n  local pl = needPlayer(a)\n  return { ok = true }\nend', on: true };
    const name = h('input', { type: 'text', value: file.name, maxlength: 40, placeholder: 'File name' });
    const sum = h('input', { type: 'text', value: file.summary || '', maxlength: 200, placeholder: 'What it does' });
    const acts = h('textarea', { style: 'min-height:140px;font-family:monospace' }); acts.value = JSON.stringify(file.actions, null, 1);
    const lu = h('textarea', { style: 'min-height:200px;font-family:monospace' }); lu.value = file.luau || '';
    const box = h('div', { class: 'well stack' }, h('h3', {}, f ? 'Edit file' : 'New file'), name, sum, h('label', { class: 'muted small' }, 'Actions (JSON)'), acts, h('label', { class: 'muted small' }, 'Luau handlers'), lu,
      h('div', { style: 'display:flex;gap:8px' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
        let a; try { a = JSON.parse(acts.value); } catch (e) { return toast('The actions JSON is not valid.', 'bad'); }
        await act(() => post('/api/developer/files', { op: 'save', file: Object.assign({}, file, { name: name.value, summary: sum.value, actions: a, luau: lu.value, src: file.src || 'manual' }) }), 'Saved. Copy the bridge script again.'); load();
      } }, 'Save'), h('button', { class: 'btn ghost', type: 'button', onclick: () => load() }, 'Cancel')));
    main.replaceChildren(box); box.scrollIntoView({ behavior: 'smooth' });
  }

  try { servers = (await api('/api/developer/servers')).servers; } catch (e) { toast(e.message, 'bad'); }
  sel.replaceChildren(h('option', { value: '' }, 'Choose a server...'), ...servers.map((s) => h('option', { value: s.id }, s.name + (s.ultra ? '' : ' (needs Ultra)'))));
  if (!servers.some((s) => s.id === gid)) gid = '';
  sel.value = gid; load();
})();
