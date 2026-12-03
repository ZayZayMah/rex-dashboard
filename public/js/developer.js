'use strict';
/* Developer area: access gate -> tool hub -> projects -> step-by-step setup (one step at a time). */
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('profile');
  if (REX.blocked) return;
  if (!me) return app.replaceChildren(stateScreen('Log in first', 'Log in with Discord to use developer tools.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')));
  let st = { state: 'none' };
  try { st = await api('/api/developer/me'); } catch (e) { /* treated as no access */ }
  const wrap = h('div', { class: 'wrap narrow stack dv', style: 'padding:30px 0 70px' });
  app.replaceChildren(wrap);
  const put = (...n) => { wrap.replaceChildren(...n.filter(Boolean)); window.scrollTo({ top: 0 }); };
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied', 'ok'); } catch (e) { toast('Could not copy. Select the text and copy it yourself.', 'bad'); } };
  const guard = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message || 'Something went wrong', 'bad'); return null; } };
  const img = (n, alt) => h('img', { class: 'dv-img', src: '/img/dev/' + n, alt, loading: 'lazy', width: 860, height: 480 });
  const IMGNOTE = h('p', { class: 'muted small' }, 'The pictures are simple drawings of Roblox Studio, not real screenshots. Your buttons may look a little different, but they are in the same places.');

  /* ---------- access gate: nobody opens the tools without being approved (owners are always allowed) ---------- */
  if (!['approved', 'owner'].includes(st.state)) {
    const note = h('textarea', { maxlength: 300, placeholder: 'What game are you making, and what do you want Rex to do in it?', style: 'min-height:80px' });
    const label = { pending: 'Your request was sent. A Rex owner will look at it. Come back later.', denied: 'Your last request was declined. You can ask again later.', revoked: 'Your developer access was removed.' }[st.state];
    return put(h('h1', {}, 'Developer access'), h('p', { class: 'muted' }, 'Developer tools are invite-only. A Rex owner has to approve you, and each server you connect needs Rex Ultra.'),
      label ? h('div', { class: 'well' }, label) : null,
      st.state === 'pending' ? null : h('div', { class: 'well stack' }, note, h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await guard(() => api('/api/developer/request', { method: 'POST', body: { note: note.value } }), 'Request sent'); if (r) location.reload(); } }, 'Ask for access')));
  }

  /* ---------- data ---------- */
  let servers = [];
  async function loadServers() { try { servers = (await api('/api/developer/servers')).servers; } catch (e) { toast(e.message, 'bad'); servers = []; } }
  const STEPS = ['About your game', 'Add Rex to your game', 'Tell Rex about it', 'Choose features', 'Build and finish'];
  const GENRES = ['Obby', 'Tycoon', 'Simulator', 'Roleplay', 'Fighting / PvP', 'Shooter', 'Horror', 'Racing', 'Puzzle / quiz', 'Survival', 'Other'];

  /* ---------- hub: pick a developer tool ---------- */
  function hub() {
    put(h('h1', {}, 'Developer'), h('p', { class: 'muted' }, 'Pick a tool. More are on the way.'),
      h('div', { class: 'dv-tools' },
        h('button', { class: 'dv-tool', type: 'button', onclick: projects }, h('span', { class: 'dv-ic' }, '🎮'), h('b', {}, 'Roblox game linking setup'), h('span', { class: 'muted small' }, 'Connect a Roblox game to Rex and control it from Discord and the website.')),
        h('div', { class: 'dv-tool off' }, h('span', { class: 'dv-ic' }, '🧩'), h('b', {}, 'More tools'), h('span', { class: 'muted small' }, 'Coming soon.'))));
  }

  /* ---------- projects: made already, or add a new one ---------- */
  async function projects() {
    put(h('p', {}, h('span', { class: 'spin' }), ' Loading...'));
    await loadServers();
    const mine = servers.filter((s) => s.project);
    const back = h('button', { class: 'btn ghost', type: 'button', onclick: hub }, 'Back');
    put(h('div', { class: 'row-b' }, back), h('h1', {}, 'Roblox game linking'),
      h('div', { class: 'well stack' }, h('h3', {}, 'Your projects'), mine.length ? mine.map((s) => h('div', { class: 'dv-proj' },
        h('div', { class: 'grow' }, h('b', {}, s.project.name || 'Untitled game'), h('div', { class: 'muted small' }, 'Server: ' + s.name + ' - ' + (s.project.done ? 'Setup complete' : 'Step ' + s.project.step + ' of 5'))),
        s.project.done ? h('a', { class: 'btn', href: '/game?gid=' + s.id }, 'Open control room') : null,
        h('button', { class: 'btn ' + (s.project.done ? 'ghost' : ''), type: 'button', onclick: () => wizard(s.id, s.project.done ? 5 : s.project.step) }, s.project.done ? 'Edit setup' : 'Continue'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { if (!confirm('Delete this project? The link and files stay, only the setup progress is removed.')) return; await guard(() => api('/api/developer/project', { method: 'POST', body: { gid: s.id, op: 'reset' } }), 'Deleted'); projects(); } }, 'Delete'))) : h('p', { class: 'muted' }, 'No projects yet.')),
      h('div', { class: 'well stack' }, h('h3', {}, 'Add a new project'), h('p', { class: 'muted small' }, 'You will be guided one step at a time. It takes about 10 minutes.'),
        h('button', { class: 'btn', type: 'button', onclick: () => wizard('', 1) }, 'Start a new project')));
  }

  /* ---------- the step-by-step setup ---------- */
  async function wizard(gid, step) {
    await loadServers();
    let P = { name: '', desc: '', genre: '', url: '', stat: 'Coins', prompt: '', custom: '', qa: [], questions: [], feats: [], step: 1, done: false };
    let srv = null, sub = 0, phase = 'prompt', scan = '', code = null, aiMsg = '';
    async function loadProject() {
      if (!gid) return;
      const r = await guard(() => api('/api/developer/project?gid=' + gid)); if (r && r.project) P = r.project;
      srv = await guard(() => api('/api/developer/server?gid=' + gid));
    }
    await loadProject();
    step = Math.min(Math.max(step || P.step || 1, 1), 5);
    if (P.questions && P.questions.length) phase = 'questions';
    const saveP = async (extra) => { Object.assign(P, extra || {}); const r = await guard(() => api('/api/developer/project', { method: 'POST', body: { gid, project: P } })); if (r && r.project) P = r.project; return r; };

    function chrome(n, inner, nav) {
      const bar = h('ol', { class: 'dv-steps' }, STEPS.map((t, i) => h('li', { class: i + 1 < n ? 'done' : i + 1 === n ? 'now' : '' }, h('span', {}, String(i + 1)), h('em', {}, t))));
      const bang = n >= 2 ? h('button', { class: 'dv-bang', type: 'button', title: 'AI not working, or it can\'t do what you want? Ask the Rex team', onclick: () => helpPanel('other') }, '!') : null;
      put(h('div', { class: 'row-b' }, h('button', { class: 'btn ghost', type: 'button', onclick: projects }, 'Save and leave'), bang), bar, h('div', { class: 'well stack dv-card' }, inner), nav);
    }
    const nav = (back, next, nextLabel, disabled) => h('div', { class: 'row-b' }, back ? h('button', { class: 'btn ghost', type: 'button', onclick: back }, 'Back') : h('span', {}),
      next ? h('button', { class: 'btn', type: 'button', disabled: disabled ? true : null, onclick: next }, nextLabel || 'Next') : null);

    /* ---- step 1 ---- */
    function s1() {
      const name = h('input', { type: 'text', maxlength: 80, value: P.name, placeholder: 'e.g. Pizza Tycoon' });
      const sel = h('select', {}, h('option', { value: '' }, 'Choose a server...'), servers.map((s) => h('option', { value: s.id, disabled: s.ready ? null : true, selected: s.id === gid ? true : null }, s.name + (s.ready ? '' : ' - ' + s.reason))));
      if (gid) sel.disabled = true;
      const desc = h('textarea', { maxlength: 600, placeholder: 'What is your game about? What do players do?', style: 'min-height:90px' }); desc.value = P.desc;
      const genre = h('select', {}, h('option', { value: '' }, 'Choose...'), GENRES.map((g) => h('option', { value: g, selected: g === P.genre ? true : null }, g)));
      const stat = h('input', { type: 'text', maxlength: 30, value: P.stat, placeholder: 'Coins' });
      const url = h('input', { type: 'text', maxlength: 200, value: P.url, placeholder: 'Optional: your game\'s Roblox link' });
      const refresh = h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { await loadServers(); s1(); toast('Server list refreshed', 'ok'); } }, 'Refresh the list');
      chrome(1, [h('h2', {}, 'Step 1: About your game'), h('p', { class: 'muted' }, 'Tell Rex what your game is. Rex uses this so its questions and suggestions fit YOUR game, not a generic one.'),
        field('Game name', name, 'The name players see on Roblox.'),
        field('Which Discord server will control it?', h('div', { class: 'row-b' }, sel, refresh), 'Only servers where you are an Administrator, Rex is added and Rex Ultra is active can be picked. Greyed servers show the reason. Missing one? Press Refresh. If you just got admin or added Rex, log out and in again.'),
        field('What is your game about?', desc, 'A few sentences are enough.'), field('Type of game', genre), field('Name of your money', stat, 'The name of the currency in your game, for example Coins, Cash or Gems. It must match what your game calls it.'), field('Game link', url)],
        nav(null, async () => {
          if (!name.value.trim()) return toast('Give your game a name.', 'bad');
          if (!sel.value && !gid) return toast('Choose a server.', 'bad');
          if (desc.value.trim().length < 10) return toast('Write a short description of the game.', 'bad');
          if (!gid) { gid = sel.value; await loadProject(); }
          const r = await saveP({ name: name.value, desc: desc.value, genre: genre.value, stat: stat.value || 'Coins', url: url.value, step: 2 }); if (!r) return;
          if (!srv || !srv.linked) { if (!await guard(() => api('/api/developer/link', { method: 'POST', body: { gid, op: 'create' } }))) return; }
          await guard(() => api('/api/developer/link', { method: 'POST', body: { gid, op: 'stat', stat: P.stat } }));
          srv = await guard(() => api('/api/developer/server?gid=' + gid)); step = 2; sub = 0; s2();
        }, 'Next: add Rex to your game'));
    }
    const field = (l, el, hint) => h('div', { class: 'stack', style: 'gap:4px' }, h('label', {}, h('b', {}, l)), el, hint ? h('span', { class: 'muted small' }, hint) : null);

    /* ---- step 2 (a small pager inside the step) ---- */
    const SUB = [
      { t: 'Allow your game to talk to Rex', body: () => [h('p', {}, 'By default Roblox stops games from contacting websites. Rex needs this switched on, or nothing can reach your game.'), img('studio-4-http.svg', 'Game Settings, Security tab with Allow HTTP Requests turned on'),
        h('ol', {}, ['In Roblox Studio open your game (File > Open from Roblox).', 'Click HOME at the top, then the Game Settings button (a cog).', 'Choose Security on the left.', 'Switch Allow HTTP Requests ON, then press Save.'].map((x) => h('li', {}, x))), IMGNOTE] },
      { t: 'Add a Script in the right place', body: () => [h('p', {}, 'Rex lives in a Script that runs on Roblox\'s servers. It must go in a spot called ServerScriptService. This is the safe place, where players can never see or edit it.'),
        img('studio-1-explorer.svg', 'Studio Explorer panel with ServerScriptService highlighted'), img('studio-2-insert.svg', 'Right-click menu: Insert Object, Script'),
        h('ol', {}, ['Look for the Explorer panel on the right. If it is missing: VIEW > Explorer.', 'Right-click ServerScriptService.', 'Choose Insert Object, then Script. It must be Script, not LocalScript.'].map((x) => h('li', {}, x)))] },
      { t: 'Paste Rex\'s script', body: () => { const b = h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await guard(() => api('/api/developer/bridge?gid=' + gid)); if (r) copy(r.script); } }, 'Copy Rex\'s script');
        return [h('p', {}, 'This is the script that connects your game to Rex. It already contains your private key, so do not share it or post it anywhere.'), h('div', { class: 'row-b' }, b, h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await guard(() => api('/api/developer/bridge?gid=' + gid)); if (!r) return; const a = h('a', { href: URL.createObjectURL(new Blob([r.script], { type: 'text/plain' })), download: 'RexBridge.server.lua' }); document.body.append(a); a.click(); a.remove(); } }, 'Download instead')),
          img('studio-3-paste.svg', 'Script editor with the default code deleted and Rex\'s script pasted'),
          h('ol', {}, ['Double-click the new Script so it opens.', 'Select everything inside (Ctrl+A) and delete it.', 'Paste Rex\'s script (Ctrl+V).', 'Rename the Script to RexBridge: select it and press F2.'].map((x) => h('li', {}, x)))]; } },
      { t: 'Test it', body: () => { const stat = h('div', { class: 'dv-status' }); const check = async () => { srv = await guard(() => api('/api/developer/server?gid=' + gid)); stat.replaceChildren(srv && srv.online ? h('span', { class: 'badge ok' }, 'Connected! Rex can see your game' + (srv.players ? ' (' + srv.players + ' players)' : '')) : h('span', { class: 'badge warn' }, 'Not connected yet')); const nb = wrap.querySelector('[data-next]'); if (nb) nb.disabled = !(srv && srv.online); return srv && srv.online; };
        check(); const timer = setInterval(async () => { if (!document.body.contains(stat)) return clearInterval(timer); if (await check()) clearInterval(timer); }, 5000);
        return [h('p', {}, 'Now run your game so Rex can see it. Rex checks every few seconds by itself.'), img('studio-5-test.svg', 'Studio Test tab with Play pressed and Output showing the Rex lines'),
          h('ol', {}, ['Click TEST at the top, then Play.', 'Look at the Output window at the bottom. You should see a line starting with [Rex].', 'Publish your game (File > Publish to Roblox) so real servers get the script too.'].map((x) => h('li', {}, x))),
          stat, h('button', { class: 'btn ghost', type: 'button', onclick: check }, 'Check now'),
          h('details', {}, h('summary', {}, 'Still not connected?'), h('ul', { class: 'muted small' }, ['Is Allow HTTP Requests ON and saved?', 'Is the script a Script (not LocalScript) inside ServerScriptService?', 'Does Output show a red warning mentioning [Rex]? It says what is wrong.', 'Does the server have Rex Ultra and is the link switched on?'].map((x) => h('li', {}, x)))), IMGNOTE]; } }];
    function s2() {
      const cur = SUB[sub];
      const nextBtn = sub < 3 ? h('button', { class: 'btn', type: 'button', 'data-next': '1', onclick: () => { sub++; s2(); } }, 'Next part') : h('button', { class: 'btn', type: 'button', 'data-next': '1', disabled: srv && srv.online ? null : true, onclick: async () => { await saveP({ step: 3 }); step = 3; s3(); } }, 'Next: tell Rex about your game');
      chrome(2, [h('h2', {}, 'Step 2: Add Rex to your game'), h('p', { class: 'muted' }, 'Part ' + (sub + 1) + ' of 4: ' + cur.t), h('h3', {}, cur.t), ...cur.body()],
        h('div', { class: 'row-b' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (sub) { sub--; s2(); } else { step = 1; s1(); } } }, 'Back'), h('div', { class: 'row-b' }, sub === 3 && !(srv && srv.online) ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await saveP({ step: 3 }); step = 3; s3(); } }, 'Skip for now') : null, nextBtn)));
    }

    /* ---- help for the Rex team (red !) ---- */
    function helpPanel(kind, why) {
      const notes = h('textarea', { maxlength: 800, placeholder: 'Anything else the Rex team should know?', style: 'min-height:70px' });
      const paste = h('textarea', { placeholder: 'Paste what the scanner printed here (everything between the two REX SCAN lines)', style: 'min-height:110px' }); paste.value = scan;
      const box = h('div', { class: 'well stack dv-help' }, h('h3', {}, 'Ask the Rex team'), why ? h('p', { class: 'warnbox' }, why) : null,
        h('p', { class: 'muted' }, 'If Rex AI is down, or it can\'t make what you want, the Rex team can write the file for you. Rex packs up everything you already filled in (game name, description, your answers and wishes) and the owners get it. They need your game\'s data too:'),
        h('ol', {}, ['Copy the scanner script below.', 'In Studio open VIEW > Command Bar, paste it, press Enter.', 'Copy what appears between the two REX SCAN lines (in the Output window).', 'Paste it in the box, then press Send.'].map((x) => h('li', {}, x))),
        img('studio-6-scanner.svg', 'Studio command bar and output window'), h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await guard(() => api('/api/developer/scanner')); if (r) copy(r.script); } }, 'Copy scanner script'), paste, notes,
        h('div', { class: 'row-b' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => resume() }, 'Close'), h('button', { class: 'btn', type: 'button', onclick: async () => { scan = paste.value; const r = await guard(() => api('/api/developer/help', { method: 'POST', body: { gid, kind, scan: paste.value, notes: notes.value } }), 'Sent to the Rex team. They will add your file.'); if (r) resume(); } }, 'Send to the Rex team')));
      put(box);
    }
    const resume = () => ({ 1: s1, 2: s2, 3: s3, 4: s4, 5: s5 }[step]());

    /* ---- step 3: describe + questions ---- */
    function s3() {
      if (phase === 'prompt' || !P.questions.length) {
        const prompt = h('textarea', { maxlength: 1200, placeholder: 'Example: I want to give players money from Discord, run a double-coins event, and kick cheaters.', style: 'min-height:120px' }); prompt.value = P.prompt;
        chrome(3, [h('h2', {}, 'Step 3: Tell Rex about it'), h('p', { class: 'muted' }, 'In your own words, what should Rex be able to do in your game? Rex AI reads this and then asks a few short questions that match YOUR game. Questions that don\'t apply to it are skipped.'), prompt, aiMsg ? h('p', { class: 'warnbox' }, aiMsg) : null],
          nav(() => { step = 2; sub = 3; s2(); }, async (e) => {
            if (prompt.value.trim().length < 10) return toast('Write a little more so Rex understands.', 'bad');
            const b = e && e.target; if (b) { b.disabled = true; b.textContent = 'Rex is thinking...'; }
            await saveP({ prompt: prompt.value });
            const r = await guard(() => api('/api/developer/ai', { method: 'POST', body: { gid, stage: 'questions' } }));
            if (b) { b.disabled = false; b.textContent = 'Ask me the questions'; }
            if (!r) return;
            if (!r.ok) { aiMsg = r.message || ''; return helpPanel('ai_down', (r.message || 'The AI could not help right now.')); }
            aiMsg = ''; P.questions = r.questions; P.qa = r.questions.map((q) => ({ id: q.id, q: q.q, a: '' })); await saveP(); phase = 'questions'; s3();
          }, 'Ask me the questions'));
        return;
      }
      const inputs = P.questions.map((q) => { const old = (P.qa.find((x) => x.id === q.id) || {}).a || '';
        let el; if (q.kind === 'yesno') el = h('select', {}, ['', 'Yes', 'No'].map((o) => h('option', { value: o, selected: o === old ? true : null }, o || 'Choose...')));
        else if (q.kind === 'choice' && q.options && q.options.length) el = h('select', {}, ['', ...q.options].map((o) => h('option', { value: o, selected: o === old ? true : null }, o || 'Choose...')));
        else { el = h('input', { type: 'text', maxlength: 300, value: old, placeholder: q.hint || '' }); }
        return { q, el }; });
      chrome(3, [h('h2', {}, 'Step 3: A few questions'), h('p', { class: 'muted' }, 'Rex AI picked these because of what you wrote. Short answers are fine. If you don\'t know, write "not sure".'), ...inputs.map(({ q, el }) => field(q.q, el, q.hint && q.kind !== 'text' ? q.hint : ''))],
        nav(() => { phase = 'prompt'; P.questions = []; s3(); }, async () => {
          if (inputs.some(({ el }) => !el.value.trim())) return toast('Please answer every question.', 'bad');
          P.qa = inputs.map(({ q, el }) => ({ id: q.id, q: q.q, a: el.value })); await saveP({ step: 4 }); step = 4; s4();
        }, 'Next: choose features'));
    }

    /* ---- step 4: features ---- */
    const STD = [{ id: 'cmd_give', label: 'Discord command: give a player money', desc: 'Adds /rbx-give so staff can give money to a member who linked their Roblox account.' },
      { id: 'cmd_announce', label: 'Discord command: announce in the game', desc: 'Adds /rbx-announce to show a message to everyone in the game.' },
      { id: 'cmd_stats', label: 'Discord command: look up a player\'s stats', desc: 'Adds /rbx-stats.' }, { id: 'cmd_kick', label: 'Discord command: kick a player', desc: 'Adds /rbx-kick.' }];
    let std = {};
    async function s4() {
      if (!P.feats.length && !P.featsTried) {
        put(h('p', {}, h('span', { class: 'spin' }), ' Rex is thinking about features for your game...'));
        const r = await guard(() => api('/api/developer/ai', { method: 'POST', body: { gid, stage: 'features' } })); P.featsTried = true;
        if (r && r.ok) { P.feats = r.feats; await saveP(); } else if (r) aiMsg = r.message || '';
      }
      const list = P.feats.map((f) => ({ f, cb: h('input', { type: 'checkbox', checked: f.on ? true : null }) }));
      const stdBoxes = STD.map((s) => ({ s, cb: h('input', { type: 'checkbox', checked: std[s.id] ? true : null }) }));
      const custom = h('textarea', { maxlength: 800, placeholder: 'Anything else? Describe your own features, one per line.', style: 'min-height:90px' }); custom.value = P.custom;
      const item = (cb, l, d) => h('label', { class: 'dv-feat' }, cb, h('span', {}, h('b', {}, l), h('em', { class: 'muted small' }, d)));
      chrome(4, [h('h2', {}, 'Step 4: Choose features'), h('p', { class: 'muted' }, 'Tick what you want. Rex AI will write the in-game part for these. You can add more later.'),
        P.feats.length ? [h('h3', {}, 'Ideas for your game'), ...list.map(({ f, cb }) => item(cb, f.label, f.desc))] : h('p', { class: 'warnbox' }, (aiMsg || 'No suggestions yet.') + ' Describe the features yourself below, or use the red ! to send it to the Rex team.'),
        h('h3', {}, 'Discord commands'), h('p', { class: 'muted small' }, 'These are added to your custom commands for you. They work with the Roblox blocks in the command builder.'), ...stdBoxes.map(({ s, cb }) => item(cb, s.label, s.desc)),
        h('h3', {}, 'Your own ideas'), custom],
        nav(() => { step = 3; s3(); }, async () => {
          P.feats = list.map(({ f, cb }) => Object.assign(f, { on: cb.checked })); std = {}; stdBoxes.forEach(({ s, cb }) => { std[s.id] = cb.checked; });
          if (!P.feats.some((f) => f.on) && !custom.value.trim() && !Object.values(std).some(Boolean)) return toast('Pick at least one feature, or describe your own.', 'bad');
          await saveP({ custom: custom.value, step: 5 }); step = 5; s5();
        }, 'Next: build it'));
    }

    /* ---- step 5: build, save, finish ---- */
    async function addCommands() {
      const want = STD.filter((s) => std[s.id]); if (!want.length) return 0;
      const g = await api('/api/guilds/' + encodeURIComponent(gid)); const list = Array.isArray(g.values && g.values.builder_commands) ? g.values.builder_commands.slice() : [];
      const id = () => Math.random().toString(36).slice(2, 10);
      const T = {
        cmd_give: { name: 'rbx-give', d: 'Give a player money in the Roblox game.', o: { user: true, text: true }, b: [{ type: 'roblox_action', action: 'add_stat', to: 'target', player: '', amount: '{text}', extra: '', name: 'rbx', on_fail: 'stop' }, { type: 'message', text: 'Gave {text} to {target}.' }] },
        cmd_announce: { name: 'rbx-announce', d: 'Show a message to everyone in the Roblox game.', o: { user: false, text: true }, b: [{ type: 'roblox_action', action: 'announce', to: 'user', player: '-', amount: '', extra: 'message={text}', name: 'rbx', on_fail: 'stop' }, { type: 'message', text: 'Announced in the game: {text}' }] },
        cmd_stats: { name: 'rbx-stats', d: 'Look up a player\'s stats in the Roblox game.', o: { user: true, text: false }, b: [{ type: 'roblox_stats', to: 'target', name: 'rbx' }, { type: 'message', text: 'Stats for {target}: {rbx}' }] },
        cmd_kick: { name: 'rbx-kick', d: 'Kick a player from the Roblox game.', o: { user: true, text: true }, b: [{ type: 'roblox_action', action: 'kick_player', to: 'target', player: '', amount: '', extra: 'reason={text}', name: 'rbx', on_fail: 'stop' }, { type: 'message', text: 'Kicked {target} from the game.' }] } };
      let added = 0;
      want.forEach((w) => { const t = T[w.id]; if (list.some((c) => c.name === t.name)) return;
        list.push({ id: id(), name: t.name, description: t.d, enabled: true, visibility: { mode: 'staff', see: 'use', roles: [] }, options: t.o, ephemeral: false, blocks: t.b.map((b, i) => Object.assign({ x: 80, y: 80 + i * 200 }, b)) }); added++; });
      if (added) await api('/api/guilds/' + encodeURIComponent(gid) + '/settings', { method: 'PUT', body: { changes: { builder_commands: list } } });
      return added;
    }
    function s5() {
      const scanBox = h('textarea', { placeholder: 'Optional but better results: paste the scanner output (see the red !)', style: 'min-height:70px' }); scanBox.value = scan;
      const out = h('div', { class: 'stack' });
      const summary = P.feats.filter((f) => f.on).map((f) => f.label).concat(P.custom ? ['Your own: ' + P.custom.slice(0, 80)] : []).concat(STD.filter((s) => std[s.id]).map((s) => s.label));
      const build = h('button', { class: 'btn', type: 'button', onclick: async () => {
        build.disabled = true; out.replaceChildren(h('p', {}, h('span', { class: 'spin' }), ' Rex is writing your file. This can take up to a minute.')); scan = scanBox.value;
        const r = await guard(() => api('/api/developer/ai', { method: 'POST', body: { gid, stage: 'build', scan } })); build.disabled = false;
        if (!r) return out.replaceChildren();
        if (!r.ok) { out.replaceChildren(h('p', { class: 'warnbox' }, r.message || 'The AI could not make this one.'), h('button', { class: 'btn', type: 'button', onclick: () => helpPanel('cant_build', r.message) }, 'Send it to the Rex team')); return; }
        code = r; const f = r.file;
        out.replaceChildren(h('div', { class: 'frame stack' }, h('b', {}, 'Your file: ' + f.name), h('div', { class: 'muted small' }, f.summary), h('div', { class: 'small' }, 'Actions: ' + (f.actions || []).map((a) => a.name).join(', ')),
          h('details', {}, h('summary', {}, 'See the code (recommended: read it)'), h('pre', { class: 'code', style: 'overflow:auto;max-height:260px' }, f.luau || '')), (r.notes || []).map((n) => h('div', { class: 'muted small' }, '- ' + n)),
          h('p', { class: 'muted small' }, 'This code runs in your game. Rex blocks dangerous things, but read it before you save.'),
          h('button', { class: 'btn', type: 'button', onclick: async () => { const sv = await guard(() => api('/api/developer/files', { method: 'POST', body: { gid, op: 'save', file: Object.assign({}, f, { src: 'ai', on: true }) } })); if (!sv) return; finish(); } }, 'Save the file and finish')));
      } }, 'Make my file with AI');
      chrome(5, [h('h2', {}, 'Step 5: Build and finish'), h('p', { class: 'muted' }, 'Rex has everything it needs. Here is what it will build:'), h('ul', {}, summary.map((x) => h('li', {}, x))), scanBox, build, out],
        nav(() => { step = 4; s4(); }, null));
    }
    async function finish() {
      let added = 0; try { added = await addCommands(); } catch (e) { toast('Could not add the Discord commands: ' + e.message + ' Add them in the command builder instead.', 'bad'); }
      await saveP({ done: true, step: 5 });
      const b = h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await guard(() => api('/api/developer/bridge?gid=' + gid)); if (r) copy(r.script); } }, 'Copy the new script');
      put(h('div', { class: 'well stack dv-card' }, h('h1', {}, 'Setup complete'), h('p', {}, 'Your file is saved' + (added ? ' and ' + added + ' Discord command' + (added > 1 ? 's were' : ' was') + ' added (they wait a moment to appear in Discord)' : '') + '.'),
        h('div', { class: 'well' }, h('b', {}, 'One last thing. '), 'The new actions live inside the script. Copy the new script and paste it over the old one in Studio (open RexBridge, select all, paste), then publish.'), h('div', { class: 'row-b' }, b, h('a', { class: 'btn', href: '/game?gid=' + gid }, 'Open the control room')),
        img('studio-3-paste.svg', 'Paste the new script over the old one')));
    }
    resume();
  }

  hub();
})();
