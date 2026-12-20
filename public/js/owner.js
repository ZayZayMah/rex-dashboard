'use strict';
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('owner');
  if (REX.blocked) return;
  if (!me) {
    const code = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Owner code', 'aria-label': 'Owner code', maxlength: 200 });
    const msg = h('div', { class: 'gate-msg', role: 'alert' });
    const go = h('button', { class: 'btn lg', type: 'submit' }, 'Unlock with owner code');
    const form = h('form', { class: 'gate-card', autocomplete: 'off' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), h('h1', {}, 'Owner mode'),
      h('p', { class: 'muted' }, 'Log in with Discord, or enter the owner code you made from the bot\'s direct message.'),
      h('a', { class: 'btn ghost', href: '/auth/login' }, 'Log in with Discord'), code, go, msg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (!code.value) return;
      go.disabled = true; msg.textContent = '';
      try {
        const res = await fetch('/api/ownergate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.value }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || 'That did not work.');
        location.reload();
      } catch (err) { msg.textContent = err.message; code.value = ''; code.focus(); } finally { go.disabled = false; }
    });
    return app.replaceChildren(h('div', { class: 'gate' }, form));
  }
  if (!me.is_owner) return app.replaceChildren(stateScreen('Owners only', 'This area is only for Rex owners.', h('a', { class: 'btn ghost', href: '/' }, 'Home')));
  if (!me.owner_mode) {
    return app.replaceChildren(stateScreen('Owner mode is off', 'Turn it on to use the owner tools. It switches off when you log out.',
      h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api('/api/owner/mode', { method: 'POST', body: { on: true } }); location.reload(); } catch (e) { toast(e.message, 'bad'); } } }, 'Enter Owner Mode')));
  }

  const B = (me.beta || {});
  /* Tabs are grouped so the top row stays short: a group shows its own row of sub-tabs underneath. */
  const LEAVES = [['tools', 'Tools', 'tools'], ['website', 'Website', 'website'], ['servers', 'Servers', 'people'], ['users', 'Users', 'people'], ['restrictions', 'Website bans', 'people'], ['developers', 'Developers', 'people']];
  if (B.support && B.support !== 'off') LEAVES.push(['support', 'Support', 'support']);
  if (B.email && B.email !== 'off') LEAVES.push(['inbox', 'Inbox', 'mail'], ['email', 'Email', 'mail']);
  if (B.pages && B.pages !== 'off') LEAVES.push(['pages', 'Pages', 'content']);
  LEAVES.push(['transactions', 'Transactions', 'money'], ['advent', 'Advent', 'content'], ['updates', 'Updates', 'content'], ['welcome', 'Welcome guide', 'content'], ['audit', 'Audit', 'system'], ['health', 'Health', 'system']);
  const GROUP_NAMES = { tools: 'Tools', website: 'Website', people: 'Servers & users', support: 'Support', mail: 'Mail', content: 'Pages & updates', system: 'Audit & health', money: 'Transactions' };
  const TABS = LEAVES;
  const groupOf = (id) => (LEAVES.find((l) => l[0] === id) || [])[2];
  let tab = (location.hash || '#tools').slice(1);
  if (!TABS.some((t) => t[0] === tab)) tab = 'tools';
  const nav = h('div', { class: 'tabs', role: 'tablist' });
  const pane = h('div', { class: 'owner-pane' });
  const subnav = h('div', { class: 'tabs sub', role: 'tablist' });
  app.replaceChildren(h('div', { class: 'wrap' }, h('div', { class: 'page-head' }, h('h1', {}, 'Owner mode'), h('p', { class: 'muted' }, 'Everything here is only visible to Rex owners.')), nav, subnav, pane));

  function go(id) { tab = id; history.replaceState(null, '', '#' + id); drawTabs(); render(); }
  function drawTabs() {
    const g = groupOf(tab), groups = [...new Set(LEAVES.map((l) => l[2]))];
    nav.replaceChildren(...groups.map((gid) => { const first = LEAVES.find((l) => l[2] === gid)[0]; return h('button', { type: 'button', role: 'tab', 'aria-selected': String(g === gid), class: g === gid ? 'active' : '', onclick: () => go(g === gid ? tab : first) }, GROUP_NAMES[gid]); }));
    const kids = LEAVES.filter((l) => l[2] === g);
    subnav.hidden = kids.length < 2;
    subnav.replaceChildren(...kids.map(([id, name]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), class: tab === id ? 'active' : '', onclick: () => go(id) }, name)));
  }
  const result = (box, r) => {
    box.hidden = false;
    if (r.ok) box.textContent = (r.out && r.out.code) ? 'Code: ' + r.out.code + '  (' + r.out.tier + ', ' + r.out.duration + ', ' + r.out.limit + ' use' + (r.out.limit === 1 ? '' : 's') + ')' : (r.out && r.out.text) || (r.notes || []).join(', ') || 'Done.';
    else box.textContent = Object.values(r.errors || {})[0] || 'That did not work.';
  };
  async function sendOp(op, gid, args, box) {
    box.hidden = false; box.textContent = 'Sending to Rex...';
    try {
      const res = await api('/api/owner/op', { method: 'POST', body: { op, gid, args } });
      result(box, await waitForResult(res.id));
    } catch (e) { box.textContent = e.message; }
  }
  const field = (label, el) => h('div', {}, h('label', { class: 'lbl' }, label), el);

  /* ---- status editor (lines, rotation, static status, speed) */
  function statusCard() {
    const box = h('div', { class: 'well stack' }), out = h('div', { class: 'result-box', hidden: true });
    const KINDS = ['playing', 'watching', 'listening', 'competing'], CATS = ['fun', 'stats', 'website', 'random', 'owner'];
    const sel = (opts, v) => { const e = h('select', {}, opts.map((o) => h('option', { value: o }, o))); if (v) e.value = v; return e; };
    async function run(tool, f, wait) {
      out.hidden = false; out.textContent = 'Saving...';
      try { const r = await api('/api/owner/op', { method: 'POST', body: { op: 'owner_tool', gid: '', args: { tool, f } } }); const res = await waitForResult(r.id); out.textContent = res.ok ? 'Done.' : (Object.values(res.errors || {})[0] || 'Rex could not do that.'); setTimeout(load, 1500); } catch (e) { out.textContent = e.message; }
    }
    async function load() {
      let d; try { d = await api('/api/owner/status'); } catch (e) { box.replaceChildren(h('p', { class: 'muted' }, e.message)); return; }
      const c = d.status;
      if (!c) { box.replaceChildren(h('h3', {}, 'Status'), h('p', { class: 'muted' }, 'Rex has not sent its status yet. Try again in a moment.')); return; }
      const nk = sel(KINDS), nt = h('input', { type: 'text', maxlength: 128, placeholder: 'Watching {servers} servers' }), nc = sel(CATS);
      const sk = sel(KINDS, c.static.type), st = h('input', { type: 'text', maxlength: 128, value: c.static.text || '' });
      const iv = h('input', { type: 'number', min: 15, max: 86400, value: c.interval });
      const rot = h('button', { type: 'button', class: 'btn' + (c.rotate ? '' : ' ghost'), onclick: () => run('status-rotate', { on: c.rotate ? 'off' : 'on' }) }, c.rotate ? 'Rotation is ON (tap to turn off)' : 'Rotation is OFF (tap to turn on)');
      box.replaceChildren(h('h3', {}, 'Status'), h('p', { class: 'muted small' }, 'Placeholders: {servers} {users} {commands} {uptime} {website} {ping}'), rot,
        h('div', { class: 'status-lines' }, c.lines.length ? c.lines.map((l, i) => h('div', { class: 'status-line' }, h('span', { class: 'pill' + (c.off_cats.includes(l.cat) ? ' off' : ' on') }, l.cat), h('span', { class: 'ell', style: 'flex:1;min-width:0' }, l.type + ' ' + l.text),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => run('status-remove', { n: String(i + 1) }) }, 'Remove'))) : [h('p', { class: 'muted' }, 'No lines.')]),
        h('div', { class: 'row-3' }, field('Type', nk), field('Text', nt), field('Category', nc)),
        h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => nt.value.trim() && run('status-add', { kind: nk.value, text: nt.value, cat: nc.value }) }, 'Add line')),
        h('h4', {}, 'Static status'), h('div', { class: 'row-3' }, field('Type', sk), field('Text', st), h('div', {}, h('label', { class: 'lbl' }, ' '), h('button', { type: 'button', class: 'btn', onclick: () => st.value.trim() && run('status-static', { kind: sk.value, text: st.value }) }, 'Use this only'))),
        h('h4', {}, 'Rotation speed (seconds, 15 or more)'), h('div', { style: 'display:flex;gap:8px' }, iv, h('button', { type: 'button', class: 'btn', onclick: () => run('status-interval', { secs: iv.value }) }, 'Save speed')),
        h('h4', {}, 'Categories'), h('div', { class: 'chips' }, CATS.map((k) => h('button', { type: 'button', class: 'chip' + (c.off_cats.includes(k) ? '' : ' on'), onclick: () => run('status-cat', { cat: k, on: c.off_cats.includes(k) ? 'on' : 'off' }) }, k))),
        out);
    }
    load(); return box;
  }

  /* ---- verification email: wording, variables, theme, live preview, test send */
  function verifyEmailCard(kind, heading, blurb) {
    const Q = kind === 'owner' ? '?kind=owner' : '';
    const box = h('div', { class: 'frame' }, h('p', { class: 'muted' }, 'Loading the verification email...'));
    (async () => {
      let r;
      try { r = await api('/api/owner/verify-email' + Q); } catch (e) { box.replaceChildren(h('p', { class: 'hint bad' }, e.message)); return; }
      const t = Object.assign({}, r.template), vars = r.variables || [];
      const FIELDS = [['subject', 'Subject', 'text'], ['title', 'Heading', 'text'], ['intro', 'Message', 'area'], ['label', 'Label above the code', 'text'], ['footer', 'Small print', 'area']];
      const inputs = {}, msg = h('div', { class: 'muted small' }), frame = h('iframe', { class: 've-frame', title: 'Preview', sandbox: '', style: 'width:100%;height:440px;border:1px solid var(--edge);border-radius:12px;background:#000' });
      const theme = h('select', {}, [['auto', 'Follow the website theme'], ['normal', 'Always Rex blue'], ['halloween', 'Always Halloween'], ['christmas', 'Always Christmas']].map(([v, l]) => h('option', { value: v }, l)));
      theme.value = t.theme || 'auto';
      let last = null;
      const body = () => { const b = { theme: theme.value }; FIELDS.forEach(([k]) => { b[k] = inputs[k].value; }); return b; };
      const preview = () => { clearTimeout(last); last = setTimeout(async () => { try { const p = await api('/api/owner/verify-email/preview' + Q, { method: 'POST', body: body() }); frame.srcdoc = p.html; msg.textContent = 'Preview theme: ' + p.theme + (theme.value === 'auto' ? ' (the current website theme)' : ''); } catch (e) { msg.textContent = e.message; } }, 350); };
      const rows = FIELDS.map(([k, l, kind]) => {
        const el = kind === 'area' ? h('textarea', { rows: 3 }) : h('input', { type: 'text' });
        el.value = t[k] || ''; el.maxLength = 400; el.addEventListener('input', preview); inputs[k] = el;
        return field(l, el);
      });
      theme.addEventListener('change', preview);
      const chips = h('div', { class: 'chips' }, vars.map((v) => h('button', { type: 'button', class: 'chip', title: 'Put {' + v + '} in the last box you clicked', onclick: () => { const el = document.activeElement && Object.values(inputs).includes(document.activeElement) ? document.activeElement : inputs.intro; const a = el.selectionStart || el.value.length; el.value = el.value.slice(0, a) + '{' + v + '}' + el.value.slice(el.selectionEnd || a); el.dispatchEvent(new Event('input')); } }, '{' + v + '}')));
      const save = h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api('/api/owner/verify-email' + Q, { method: 'PUT', body: body() }); msg.textContent = 'Saved.'; } catch (e) { msg.textContent = e.message; } } }, 'Save');
      const test = h('button', { class: 'btn ghost', type: 'button', onclick: async () => { msg.textContent = 'Sending a test to your email...'; try { const x = await api('/api/owner/verify-email/test' + Q, { method: 'POST', body: body() }); msg.textContent = x.ok ? 'Test sent to your own email.' : 'Gmail would not send it. Reconnect Gmail.'; } catch (e) { msg.textContent = e.message; } } }, 'Send me a test');
      const reset = h('button', { class: 'btn ghost', type: 'button', onclick: () => { FIELDS.forEach(([k]) => { inputs[k].value = r.defaults[k]; }); theme.value = 'auto'; preview(); } }, 'Reset to default');
      box.replaceChildren(h('h3', {}, heading), h('p', { class: 'muted small' }, blurb + ' Tap a variable to add it. Nothing is saved until you press Save.'),
        h('div', { class: 'stack' }, field('Look', theme), ...rows, chips, frame, h('div', { class: 'row-3' }, save, test, reset), msg));
      preview();
    })();
    return box;
  }

  /* ---- tools (the same list the /ownertools command shows) */
  function toolsTab() {
    const tier = h('select', {}, ['premium', 'priority', 'ultra'].map((t) => h('option', { value: t }, TIER_LABEL[t])));
    const dur = h('select', {}, ['1 day', '7 days', '30 days', '90 days', '1 year', 'lifetime'].map((d) => h('option', { value: d }, d)));
    dur.value = '30 days';
    const lim = h('input', { type: 'number', min: 1, max: 1000, value: 1 });
    const out1 = h('div', { class: 'result-box', hidden: true });
    async function makeCode() {
      out1.hidden = false; out1.textContent = 'Making your code...';
      try {
        const r = await api('/api/owner/op', { method: 'POST', body: { op: 'gen_code', gid: '', args: { tier: tier.value, duration: dur.value, limit: parseInt(lim.value, 10) || 1 } } });
        const code = r.code;
        out1.replaceChildren(h('code', { class: 'bigcode' }, code), ' ', h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { try { navigator.clipboard.writeText(code); toast('Copied', 'ok'); } catch (e) {} } }, 'Copy'),
          h('div', { class: 'muted small' }, TIER_LABEL[r.tier] + ', ' + r.duration + ', ' + r.limit + ' use' + (r.limit === 1 ? '' : 's') + '. It is ready to use in a few seconds, once Rex has registered it.'));
        waitForResult(r.id).then((res) => { if (!res.ok) out1.append(h('div', { class: 'hint bad' }, Object.values(res.errors || {})[0] || 'Rex could not register it.')); }).catch(() => {});
      } catch (e) { out1.textContent = e.message; }
    }
    const holder = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading tools...'));
    (async () => {
      let reg;
      try { reg = await api('/api/owner/tools'); } catch (e) { reg = null; }
      if (!reg || !reg.tools || !reg.tools.length) { holder.replaceChildren(h('div', { class: 'well' }, h('p', { class: 'muted' }, 'Rex has not sent its tool list yet. It does this a few seconds after it starts. Reload this page in a moment.'))); return; }
      let cat = (reg.categories[0] || {}).id;
      const chips = h('div', { class: 'chips' }), list = h('div', { class: 'tool-grid' });
      const drawChips = () => chips.replaceChildren(...reg.categories.map((c) => h('button', { type: 'button', class: 'chip' + (cat === c.id ? ' on' : ''), onclick: () => { cat = c.id; drawChips(); drawList(); } }, c.icon + ' ' + c.label)));
      const toolCard = (t) => {
        const inputs = {}, out = h('div', { class: 'result-box', hidden: true });
        const fields = t.fields.map((f) => {
          const el = f.type === 'select' ? h('select', {}, (f.options || []).map((o) => h('option', { value: o }, o))) : h('input', { type: f.type === 'number' ? 'number' : 'text', placeholder: f.placeholder || '', maxlength: 500 });
          inputs[f.key] = el; return field(f.label + (f.required ? '' : ' (optional)'), el);
        });
        let armed = false;
        const btn = h('button', { class: 'btn' + (t.danger ? ' danger' : ''), type: 'button' }, t.danger ? 'Run...' : 'Run');
        btn.onclick = () => {
          if (t.danger && !armed) { armed = true; btn.textContent = 'Tap again to confirm'; setTimeout(() => { armed = false; btn.textContent = 'Run...'; }, 4000); return; }
          armed = false; btn.textContent = t.danger ? 'Run...' : 'Run';
          const f = {}; Object.keys(inputs).forEach((k) => { f[k] = inputs[k].value; });
          sendOp('owner_tool', '', { tool: t.id, f }, out);
        };
        return h('div', { class: 'well tool' }, h('h4', {}, t.label), t.desc ? h('p', { class: 'muted small' }, t.desc) : null, fields.length ? h('div', { class: 'stack' }, fields) : null, h('div', { style: 'margin-top:12px' }, btn), out);
      };
      const drawList = () => list.replaceChildren(...reg.tools.filter((t) => t.cat === cat && !/^status-(list|add|remove|rotate|static|interval|cat)$/.test(t.id)).map(toolCard));
      drawChips(); drawList();
      holder.replaceChildren(chips, list);
    })();
    return h('div', { class: 'stack' },
      h('div', { class: 'frame' }, h('h3', {}, 'Generate a code'), h('p', { class: 'muted small' }, 'The code appears instantly. Rex registers it in the background.'),
        h('div', { class: 'row-3' }, field('Tier', tier), field('Length', dur), field('Uses', lim)),
        h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn', type: 'button', onclick: makeCode }, 'Generate')), out1),
      statusCard(),
      verifyEmailCard('verify', 'Verification email', 'The code email people get when they change a protected setting.'),
      verifyEmailCard('owner', 'Owner confirmation email', 'The code email you get when Rex asks you to confirm an owner action (variables: code, reason, expiry, name).'),
      h('div', { class: 'well' }, h('h3', {}, 'Bot tools'), h('p', { class: 'muted small' }, 'Exactly the same tools as /ownertools in Discord.'), holder));
  }

  /* ---- support (beta) */
  async function supportTab() {
    const wrap = h('div', { class: 'stack' }), listBox = h('div', { class: 'sup-list' }), view = h('div', { class: 'well' }, h('p', { class: 'muted' }, 'Pick a chat above.'));
    let sel = null, items = [], timer = null, shown = 0;
    let cools = [];
    let open = true, fbItems = [];
    const preview = (c) => (c.last ? c.last : 'No messages yet');
    const paintList = () => {
      const chats = items.filter((c) => c.type !== 'feedback');
      const cur = chats.find((c) => c.id === sel);
      if (cur && !open) {
        listBox.replaceChildren(h('button', { type: 'button', class: 'sup-pick', onclick: () => { open = true; paintList(); } },
          h('span', { class: 'sup-pick-name' }, (cur.flag ? '🚩 ' : '') + cur.name), h('span', { class: 'pill ' + (cur.status === 'closed' ? 'off' : 'on') }, cur.status === 'closed' ? 'Closed' : 'Open'), h('span', { class: 'muted small' }, 'Change chat ▾')));
        return;
      }
      listBox.replaceChildren(...(chats.length ? chats.map((c) => h('button', { type: 'button', class: 'sup-row2' + (sel === c.id ? ' sel' : ''), onclick: () => { open = false; pick(c.id); } },
        h('div', { class: 'sup-row2-top' }, h('b', { class: 'ell' }, (c.flag ? '🚩 ' : '') + c.name), h('span', { class: 'pill ' + (c.status === 'closed' ? 'off' : 'on') }, c.status === 'closed' ? 'Closed' : 'Open')),
        h('div', { class: 'muted small ell' }, preview(c)),
        h('div', { class: 'muted small ell' }, c.label + (c.hidden ? ' · deleted by user' : '') + (c.keep ? ' · kept' : '')))) : [h('p', { class: 'muted' }, 'No chats yet.')]));
    };
    const fbBox = h('div', { class: 'stack' });
    const paintFb = () => fbBox.replaceChildren(...(fbItems.length ? fbItems.map((f) => h('details', { class: 'fb-item' },
      h('summary', {}, h('span', { class: 'fb-sum ell' }, f.text), h('span', { class: 'pill ' + (f.status === 'done' ? 'off' : 'on') }, f.status === 'planned' ? 'Planned' : f.status === 'done' ? 'Done' : 'New')),
      h('div', { class: 'fb-body' }, h('p', { style: 'white-space:pre-wrap' }, f.text), h('p', { class: 'muted small' }, 'From ' + f.name + ' (ID ' + f.uid + ') · ' + new Date(f.ts * 1000).toLocaleString() + (f.item ? ' · Rex pointed them to: ' + f.item : '')),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
          ['new', 'planned', 'done'].filter((x) => x !== f.status).map((x) => h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { fbItems = (await api('/api/owner/support/feedback/' + f.id, { method: 'POST', body: { status: x } })).items; paintFb(); } catch (e) { toast(e.message, 'bad'); } } }, 'Mark ' + x)),
          h('button', { class: 'btn danger sm', type: 'button', onclick: async () => { if (!(await rexDialog.confirm('Delete this suggestion?', '', 'Delete', true))) return; try { fbItems = (await api('/api/owner/support/feedback/' + f.id, { method: 'POST', body: { status: 'delete' } })).items; paintFb(); } catch (e) { toast(e.message, 'bad'); } } }, 'Delete'))))) : [h('p', { class: 'muted' }, 'No suggestions yet.')]));
    async function refresh() { try { const d = await api('/api/owner/support'); items = d.items; cools = d.cools || []; paintList(); paintCools(); } catch (e) { /* ignore */ } }
    async function pick(id) {
      sel = id; shown = 0; paintList();
      const labelIn = h('input', { type: 'text', maxlength: 60, placeholder: 'e.g. Open · Waiting on your reply' }), log = h('div', { class: 'chat-log' }), input = h('textarea', { rows: 2, maxlength: 600, placeholder: 'Reply as the Rex team...' }), head = h('div', { class: 'chat-head' }), acts = h('div', { class: 'chat-actions' });
      const paint = (c) => {
        if (c.msgs.length < shown) { log.replaceChildren(); shown = 0; }
        c.msgs.slice(shown).forEach((m) => log.append(m.f === 'd' ? h('div', { class: 'divider' }, h('span', {}, m.x)) : h('div', { class: 'msg ' + (m.f === 's' ? 'u' : m.f) }, m.f === 'u' ? (c.avatar ? h('img', { class: 'av', src: c.avatar, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'av' }, '🧑')) : m.f === 's' ? h('div', { class: 'av' }, 'R') : h('img', { class: 'av rex', src: '/img/rex-logo.png', alt: '' }),
          h('div', { class: 'bd' }, h('div', { class: 'who' }, m.f === 'u' ? c.name : m.f === 's' ? 'Team' : 'Rex', h('small', {}, ' ' + new Date(m.t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))), h('div', { class: 'tx' }, String(m.x).replace(/\*\*|`/g, ''))))));
        if (c.msgs.length !== shown) log.scrollTop = log.scrollHeight;
        shown = c.msgs.length;
        head.replaceChildren(h('b', {}, c.name), h('span', { class: 'muted small' }, 'ID ' + c.uid + ' - ' + c.type + (c.flagged ? ' - flagged' : '')), c.url ? h('a', { class: 'btn ghost sm', href: c.url, target: '_blank', rel: 'noopener' }, 'Discord ticket') : null);
        labelIn.value = c.label || '';
        acts.replaceChildren(
          c.status === 'closed' ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => act('reopen') }, 'Reopen') : h('button', { class: 'btn ghost sm', type: 'button', onclick: () => act('close') }, 'Close chat'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { paint(await api('/api/owner/support/' + id + '/keep', { method: 'POST', body: { keep: !c.keep } })); refresh(); } catch (e) { toast(e.message, 'bad'); } } }, c.keep ? 'Allow auto-delete' : 'Keep (stop 30-day delete)'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => timeoutDialog(c.uid, c.name) }, c.cool ? 'Change timeout' : 'Timeout user'),
          h('button', { class: 'btn danger sm', type: 'button', onclick: async () => { if (!(await rexDialog.confirm('Delete this chat?', 'This removes it for everyone, including the owners.', 'Delete', true))) return; try { await api('/api/owner/support/' + id + '/delete', { method: 'POST', body: {} }); view.replaceChildren(h('p', { class: 'muted' }, 'Deleted.')); sel = null; refresh(); } catch (e) { toast(e.message, 'bad'); } } }, 'Delete'),
          c.status === 'closed' && c.delete_at ? h('span', { class: 'muted small' }, 'Auto-deletes ' + new Date(c.delete_at * 1000).toLocaleDateString()) : null);
      };
      async function act(a) { try { paint(await api('/api/owner/support/' + id + '/' + a, { method: 'POST', body: {} })); refresh(); } catch (e) { toast(e.message, 'bad'); } }
      async function reply() { const t = input.value.trim(); if (!t) return; input.value = ''; try { paint(await api('/api/owner/support/' + id + '/reply', { method: 'POST', body: { text: t } })); refresh(); } catch (e) { toast(e.message, 'bad'); input.value = t; } }
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); reply(); } });
      view.replaceChildren(head, h('div', { class: 'chat-in' }, labelIn, h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { paint(await api('/api/owner/support/' + id + '/status', { method: 'POST', body: { label: labelIn.value } })); refresh(); toast('Status updated', 'good'); } catch (e) { toast(e.message, 'bad'); } } }, 'Set status')), log, h('div', { class: 'chat-in' }, input, h('button', { class: 'btn', type: 'button', onclick: reply }, 'Send')), acts);
      paint(await api('/api/owner/support/' + id));
      clearInterval(timer);
      timer = setInterval(async () => { if (tab !== 'support') return clearInterval(timer); try { const c = await api('/api/owner/support/' + id); if (c.msgs.length !== shown) paint(c); refresh(); } catch (e) { /* ignore */ } }, 3500);
    }
    function timeoutDialog(uid, name) {
      const mins = h('input', { type: 'number', min: 0, value: 60, style: 'width:110px' }), unit = h('select', {}, h('option', { value: 1 }, 'minutes'), h('option', { value: 60, selected: true }, 'hours'), h('option', { value: 1440 }, 'days')), reason = h('input', { type: 'text', maxlength: 120, placeholder: 'Reason (only owners see this)' }), idIn = h('input', { type: 'text', value: uid || '', placeholder: 'Discord user ID', disabled: !!uid });
      const box = h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'While timed out they cannot start new support chats or reply in existing ones. Use 0 to remove a timeout.'), idIn, h('div', { style: 'display:flex;gap:8px' }, mins, unit), reason);
      return rexDialog.confirm('Timeout ' + (name || 'a user') + '?', box, 'Apply', true).then(async (ok) => { if (!ok) return; try { await api('/api/owner/support/timeout', { method: 'POST', body: { uid: idIn.value.trim(), name: name || '', minutes: Math.round(Number(mins.value || 0) * Number(unit.value)), reason: reason.value } }); toast('Timeout saved', 'good'); refresh(); if (sel) pick(sel); } catch (e) { toast(e.message, 'bad'); } });
    }
    const coolBox = h('div', { class: 'stack' });
    function paintCools() { coolBox.replaceChildren(...(cools.length ? cools.map((r) => h('div', { class: 'sup-row' }, h('div', { style: 'text-align:left;min-width:0' }, h('b', {}, r.name), h('div', { class: 'muted small' }, 'until ' + new Date(r.until * 1000).toLocaleString() + ' - ' + r.reason)), h('button', { class: 'btn ghost sm', type: 'button', style: 'margin-left:auto', onclick: async () => { try { await api('/api/owner/support/timeout', { method: 'POST', body: { uid: r.uid, minutes: 0 } }); refresh(); } catch (e) { toast(e.message, 'bad'); } } }, 'Remove'))) : [h('p', { class: 'muted small' }, 'Nobody is timed out.')])); }
    // answers the helper knows (added on top of the built-in ones)
    const kb = await api('/api/owner/support/kb'); const kbBox = h('div', { class: 'stack' }), kbItems = kb.items || [];
    const paintKb = () => kbBox.replaceChildren(...kbItems.map((it, i) => h('div', { class: 'well' },
      h('div', { class: 'row-2' }, field('Title', h('input', { type: 'text', value: it.title, maxlength: 80, oninput: (e) => { it.title = e.target.value; } })), field('Words that trigger it (comma separated)', h('input', { type: 'text', value: it.keys.join(', '), oninput: (e) => { it.keys = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); } }))),
      field('Answer', h('textarea', { rows: 3, maxlength: 800, oninput: (e) => { it.answer = e.target.value; } }, it.answer)),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { kbItems.splice(i, 1); paintKb(); } }, 'Remove'))));
    paintKb();
    const kbStatus = h('span', { class: 'muted small' });
    try { fbItems = (await api('/api/owner/support/feedback')).items || []; } catch (e) { fbItems = []; }
    paintFb();
    wrap.append(h('div', { class: 'frame sup-top' }, h('h3', {}, 'Chats'), listBox), view,
      h('details', { class: 'frame', open: fbItems.some((f) => f.status === 'new') ? true : null }, h('summary', { style: 'cursor:pointer;font-weight:700' }, 'Feedback (' + fbItems.filter((f) => f.status === 'new').length + ' new, ' + fbItems.length + ' total)'), h('p', { class: 'muted small' }, 'Suggestions Rex could not match to a feature that already exists. Open one to read it.'), fbBox),
      h('div', { class: 'frame' }, h('h3', {}, 'Timeouts'), h('p', { class: 'muted small' }, 'Rex pauses people for 10 minutes when it flags them and DMs you to choose how long. You can also do it yourself.'), coolBox, h('button', { class: 'btn ghost sm', type: 'button', style: 'margin-top:10px', onclick: () => timeoutDialog('', '') }, 'Timeout someone by ID')),
      h('div', { class: 'frame' }, h('h3', {}, 'What the helper can answer'), h('p', { class: 'muted small' }, 'Rex already knows the basics. Add your own answers here and they take effect straight away.'), kbBox,
        h('div', { style: 'display:flex;gap:10px;align-items:center;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { kbItems.push({ title: '', keys: [], answer: '' }); paintKb(); } }, 'Add an answer'),
          h('button', { class: 'btn', type: 'button', onclick: async () => { try { const r = await api('/api/owner/support/kb', { method: 'PUT', body: { items: kbItems } }); kbStatus.textContent = 'Saved ' + r.n + ' answers.'; toast('Saved', 'good'); } catch (e) { kbStatus.textContent = e.message; } } }, 'Save answers'), kbStatus)));
    await refresh();
    const deep = new URLSearchParams(location.search).get('support');
    if (deep && /^[0-9a-f]{12}$/.test(deep)) { open = false; pick(deep); }
    return wrap;
  }

  /* ---- pages (beta) */
  async function pagesTab() {
    const wrap = h('div', { class: 'stack' }), list = h('div', { class: 'sup-list' });
    const link = (n) => location.origin + '/pages/' + n;
    async function copy(n) { try { await navigator.clipboard.writeText(link(n)); toast('Link copied', 'good'); } catch (e) { rexDialog.alert('Page link', link(n)); } }
    async function load() {
      let d; try { d = await api('/api/owner/pages'); } catch (e) { list.replaceChildren(h('p', { class: 'muted' }, e.message)); return; }
      const pkey = (p) => p.premade === 'features' ? 'page_features' : p.premade === 'fixes' ? 'page_fixes' : 'topic:' + p.name;
      const row = (p) => h('div', { class: 'sup-row' },
        h('div', { style: 'text-align:left;min-width:0' }, h('b', {}, p.title), h('div', { class: 'muted small ell' }, '/pages/' + p.name + (p.hide_nav ? ' · no navigation bar' : '') + (p.premade ? (p.detached ? ' · edited by hand, no longer updates itself' : ' · updates itself') : ''))),
        h('div', { style: 'margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end' },
          p.premade && p.detached ? h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await api('/api/owner/updates/follow', { method: 'POST', body: { item: pkey(p) } }); toast('This page follows the updates again', 'good'); load(); } catch (e) { toast(e.message, 'bad'); } } }, 'Follow updates again') : null,
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => copy(p.name) }, 'Copy link'),
          h('a', { class: 'btn ghost sm', href: '/pages/' + p.name, target: '_blank', rel: 'noopener' }, 'Open'),
          h('a', { class: 'btn sm', href: '/page-builder?name=' + p.name }, 'Edit'),
          (p.name === 'updates' || p.name === 'bug-fixes') ? h('span', { class: 'muted small' }, 'Always kept') : h('button', { class: 'btn danger sm', type: 'button', onclick: async () => { if (!(await rexDialog.confirm(p.premade ? 'Delete the premade page /pages/' + p.name + '?' : 'Remove /pages/' + p.name + '?', p.premade ? 'Are you sure? The page stops working straight away and any links to it in your other pages turn into / (in emails, {site_url}). It will not come back until a newer update uses this topic. Premade update pages also delete themselves once their update disappears from the website.' : 'The link will stop working straight away.', p.premade ? 'Delete page' : 'Remove', true))) return; try { await api('/api/owner/pages/' + p.name, { method: 'DELETE' }); toast('Removed', 'good'); load(); } catch (e) { toast(e.message, 'bad'); } } }, p.premade ? 'Delete' : 'Remove')));
      const prem = d.items.filter((p) => p.premade), mine = d.items.filter((p) => !p.premade);
      list.replaceChildren(
        ...(prem.length ? [h('h4', { style: 'margin:6px 0 2px' }, 'Premade'), h('p', { class: 'muted small', style: 'margin:0 0 6px' }, 'Made by Rex from your updates. They change by themselves after each update until you edit one by hand.'), ...prem.map(row)] : []),
        h('h4', { style: 'margin:14px 0 2px' }, 'Your pages'),
        ...(mine.length ? mine.map(row) : [h('p', { class: 'muted' }, 'No pages of your own yet. Create one to get started.')]));
    }
    wrap.append(h('div', { class: 'frame' }, h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap' }, h('h3', { style: 'margin:0' }, 'Custom pages'), h('a', { class: 'btn', href: '/page-builder' }, 'New page')),
      h('p', { class: 'muted small' }, 'Pages open from their link only (nothing on the site points to them). They follow the website theme and are built in the same editor as emails.'), list));
    await load();
    return wrap;
  }

  /* ---- updates */
  async function updatesTab() {
    const d = await api('/api/owner/updates');
    const wrap = h('div', { class: 'stack' });
    const feats = d.features.map((f) => Object.assign({}, f, { items: (f.items || []).slice() })), fixes = d.fixes.map((x) => Object.assign({}, x));
    let intro = d.intro || '';
    const today = new Date().toISOString().slice(0, 10);
    const lf = (label, el) => h('label', { class: 'tt-f' }, h('span', {}, label), el);
    const fl = h('div', { class: 'stack' }), xl = h('div', { class: 'stack' });
    const paint = () => {
      fl.replaceChildren(...feats.map((f, i) => h('div', { class: 'well' },
        h('div', { class: 'row-2' }, lf('Title', h('input', { type: 'text', maxlength: 90, value: f.title, oninput: (e) => { f.title = e.target.value; } })), lf('Date', h('input', { type: 'date', value: f.date, oninput: (e) => { f.date = e.target.value; } }))),
        h('div', { class: 'row-2' }, lf('Page it links to (/pages/…)', h('input', { type: 'text', maxlength: 40, value: f.topic || '', placeholder: 'e.g. support', oninput: (e) => { f.topic = e.target.value.trim().toLowerCase(); } })),
          lf('Short summary (empty = first bullet)', h('input', { type: 'text', maxlength: 220, value: f.summary || '', oninput: (e) => { f.summary = e.target.value; } }))),
        lf('Details, one bullet per line', h('textarea', { rows: 4, oninput: (e) => { f.items = e.target.value.split('\n').filter((x) => x.trim()); } }, f.items.join('\n'))),
        h('div', { style: 'display:flex;gap:14px;align-items:center;flex-wrap:wrap' },
          h('label', {}, h('input', { type: 'checkbox', checked: !!f.pinned, onchange: (e) => { f.pinned = e.target.checked; } }), ' Keep after 30 days'),
          h('label', {}, h('input', { type: 'checkbox', checked: !!f.big, onchange: (e) => { f.big = e.target.checked; } }), ' Big update'),
          h('button', { class: 'btn danger sm', type: 'button', onclick: () => { feats.splice(i, 1); paint(); } }, 'Remove')))),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { feats.unshift({ id: 'm' + Date.now().toString(36), title: '', date: today, topic: '', summary: '', items: [], pinned: false, big: false }); paint(); } }, 'Add a feature'));
      xl.replaceChildren(...fixes.map((x, i) => h('div', { class: 'row-2', style: 'align-items:end' },
        lf('Fix', h('input', { type: 'text', maxlength: 240, value: x.text, oninput: (e) => { x.text = e.target.value; } })),
        h('div', { style: 'display:flex;gap:8px' }, h('input', { type: 'date', value: x.date, oninput: (e) => { x.date = e.target.value; } }), h('button', { class: 'btn danger sm', type: 'button', onclick: () => { fixes.splice(i, 1); paint(); } }, 'Remove')))),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { fixes.unshift({ id: '', text: '', date: today }); paint(); } }, 'Add a fix'));
    };
    paint();
    const state = (k) => d.detached[k] ? 'edited by hand' : 'updates itself';
    wrap.append(
      h('div', { class: 'frame' }, h('h3', {}, 'Updates'),
        h('p', { class: 'muted small' }, 'This feeds the public /updates page and the premade pages and emails. New entries arrive by themselves each time you update the bot or the website, and are kept for ' + d.keep_days + ' days. Edit anything here and press Save.'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, h('a', { class: 'btn ghost sm', href: '/updates', target: '_blank', rel: 'noopener' }, 'Open /updates'), h('a', { class: 'btn ghost sm', href: '/pages/updates', target: '_blank', rel: 'noopener' }, 'Premade page'), h('a', { class: 'btn ghost sm', href: '/pages/bug-fixes', target: '_blank', rel: 'noopener' }, 'Bug fixes page')),
        h('ul', { class: 'upd-list' },
          h('li', {}, 'Updates page (premade): ' + state('page_features')), h('li', {}, 'Bug fixes page (premade): ' + state('page_fixes')),
          h('li', {}, 'Updates email (premade): ' + state('email_features')), h('li', {}, 'Bug fixes email (premade): ' + state('email_fixes'))),
        h('p', { class: 'muted small' }, 'Edit the premade pages in the Pages tab and the premade emails in the Email tab, under "Premade".')),
      h('div', { class: 'frame' }, lf('Line under the heading (empty = default)', h('input', { type: 'text', maxlength: 300, value: intro, oninput: (e) => { intro = e.target.value; } }))),
      h('div', { class: 'frame' }, h('h3', {}, 'New features'), fl),
      h('div', { class: 'frame' }, h('h3', {}, 'Minor updates and bug fixes'), xl),
      h('button', { class: 'btn', type: 'button', onclick: async (ev) => { ev.currentTarget.disabled = true; try { await api('/api/owner/updates', { method: 'PUT', body: { intro, features: feats.filter((f) => f.title.trim()), fixes: fixes.filter((x) => x.text.trim()) } }); toast('Saved. Pages and emails are refreshed.', 'good'); } catch (e) { toast(e.message, 'bad'); } ev.currentTarget.disabled = false; } }, 'Save'));
    if ((d.owner_notes || []).length) wrap.append(h('div', { class: 'frame' }, h('h3', {}, 'Owner-only changes'), h('p', { class: 'muted small' }, 'Changes that only matter to owners. These are never shown on the public updates page, in emails or in the Discord update log.'),
      d.owner_notes.map((n) => h('div', { class: 'well' }, h('b', {}, n.title || n.id), h('span', { class: 'muted small' }, '  ' + n.date), h('ul', {}, n.items.map((t) => h('li', {}, t)))))));
    return wrap;
  }

  /* ---- Gmail connect steps (also used by the Inbox tab) */
  function connectSteps(st, verb) {
    const paste = h('input', { type: 'text', placeholder: 'http://localhost/?code=4/0A...', maxlength: 1500 });
    return h('div', {}, h('ol', { class: 'howto' }, h('li', {}, 'Press "Open Google" and allow Rex to read and send email from your account (tick every box).'), h('li', {}, 'Google then sends you to a page that will not load (http://localhost). That is expected.'), h('li', {}, 'Copy the whole address from the browser bar and paste it below.')),
      h('a', { class: 'btn', href: st.auth_url, target: '_blank', rel: 'noopener' }, 'Open Google'), h('div', { style: 'margin-top:12px' }, field('Pasted address', paste)),
      h('button', { class: 'btn', style: 'margin-top:12px', type: 'button', onclick: async () => { try { await api('/api/owner/email/connect', { method: 'POST', body: { url: paste.value } }); location.reload(); } catch (e) { toast(e.message, 'bad'); } } }, verb || 'Connect'));
  }

  /* ---- email (beta) */
  async function emailTab() {
    const st = await api('/api/owner/email');
    const wrap = h('div', { class: 'stack' });
    const status = h('div', { class: 'hint', role: 'status' });
    // 1. Gmail connection
    const conn = h('div', { class: 'frame' }, h('h3', {}, 'Gmail'));
    if (!st.configured) {
      conn.append(h('p', { class: 'muted small' }, 'Gmail is not set up yet. In Google Cloud, create an OAuth client (type "Desktop app" or "Web application", redirect http://localhost), turn on the Gmail API, then add GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET as secrets on the Cloudflare worker. Reload this page afterwards.'));
    } else if (st.connected) {
      conn.append(h('p', {}, 'Sending from ', h('b', {}, st.connected)), h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Disconnect Gmail?', 'You can connect it again any time.', 'Disconnect', true)) { await api('/api/owner/email/disconnect', { method: 'POST', body: {} }); location.reload(); } } }, 'Disconnect'));
      if (!st.can_read) conn.append(h('div', { class: 'well', style: 'margin-top:12px' }, h('h4', { style: 'margin:0 0 6px' }, 'Turn on the Inbox'), h('p', { class: 'muted small' }, 'To read and reply to the emails you receive, Google needs to ask for one more permission. Reconnect once and tick the new box.'), connectSteps(st, 'Reconnect')));
    } else {
      conn.append(connectSteps(st, 'Connect'));
    }
    wrap.append(conn);
    function tagsCard() {
      const list = h('div', { class: 'stack' }), msg = h('span', { class: 'muted small' }); let tg = st.tags.map((x) => Object.assign({}, x));
      const paint = () => list.replaceChildren(...tg.map((x, i) => h('div', { class: 'well' }, h('div', { class: 'row-2' }, field('Tag name', h('input', { type: 'text', maxlength: 30, value: x.name, oninput: (e) => { x.name = e.target.value; } })), field('What it is (people see this)', h('input', { type: 'text', maxlength: 120, value: x.desc || '', oninput: (e) => { x.desc = e.target.value; } }))),
        h('button', { class: 'btn ghost sm', type: 'button', disabled: tg.length < 2, onclick: () => { tg.splice(i, 1); paint(); } }, 'Remove'))));
      paint();
      return h('div', { class: 'frame' }, h('h3', {}, 'Email tags'), h('p', { class: 'muted small' }, 'Tags are the kinds of email people can choose on their preferences page. Send an email to a tag and only people who kept it on get it. Removing a tag pauses any automatic email that was using it.'), list,
        h('div', { style: 'display:flex;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (tg.length < 12) { tg.push({ name: '', desc: '' }); paint(); } } }, 'Add a tag'),
          h('button', { class: 'btn', type: 'button', onclick: async () => { try { const r = await api('/api/owner/email/tags', { method: 'PUT', body: { tags: tg } }); tg = r.tags; st.tags = r.tags; msg.textContent = 'Saved.'; toast('Tags saved', 'good'); paint(); } catch (e) { msg.textContent = e.message; toast(e.message, 'bad'); } } }, 'Save tags'), msg));
    }

    // 2. saved emails
    const A = st.audience, tagName = (id) => ((st.tags.find((t) => t.id === id) || {}).name) || id, label = (v) => v === 'target' ? 'Only the person it happens to' : v === 'everyone' ? 'Everyone' : v === 'essential' ? 'Essential' : (v || '').startsWith('tag:') ? 'Tag: ' + tagName(v.slice(4)) : v;
    const rule = (t) => t.system ? 'Sent automatically with every code, variables: {code} {name} {reason} {expiry} {changes} {server}' : t.send_when === 'manual' ? 'Sent by you, by hand' : (st.events[t.send_when] || t.send_when) + ' → ' + label(t.send_to) + ' → ' + (st.send_at[t.when_at || 'now'] || '').toLowerCase() + (t.when_at === 'time' ? ' ' + t.at_time + ' UTC' : '') + (t.enabled ? '' : ' (paused)');
    const statusLine = h('div', { class: 'hint', role: 'status' });
    const rows = h('div', { class: 'stack' });
    const mrow = (t) => h('div', { class: 'well mail-row' },
      h('div', {}, h('b', {}, t.name), h('div', { class: 'muted small' }, t.subject), h('div', { class: 'small' }, rule(t)), h('div', { class: 'muted small' }, 'Sent ' + (t.sent || 0) + ' time' + (t.sent === 1 ? '' : 's') + ' · edited ' + timeAgo(t.updated) + (t.premade ? (t.detached ? ' · edited by hand, no longer updates itself' : ' · updates itself') : ''))),
      h('div', { class: 'mail-acts' },
        t.premade && t.detached ? h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await api('/api/owner/updates/follow', { method: 'POST', body: { item: 'email_' + t.premade } }); toast('This email follows the updates again', 'good'); location.reload(); } catch (e) { toast(e.message, 'bad'); } } }, 'Follow updates again') : null,
        h('a', { class: 'btn sm', href: '/email-builder?id=' + t.id }, 'Edit'), t.system ? h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Reset "' + t.name + '"?', 'The design and subject go back to the default. Your edits are lost.', 'Reset', true)) { try { await api('/api/owner/email/templates/' + t.id + '/reset', { method: 'POST', body: {} }); toast('Reset to the default design', 'good'); location.reload(); } catch (e) { toast(e.message, 'bad'); } } } }, 'Reset') : h('button', { class: 'btn ghost sm', type: 'button', onclick: () => sendDialog(t) }, 'Send…'),
        (t.premade || t.system) ? null : h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Delete "' + t.name + '"?', 'This cannot be undone. Automatic sending of it stops.', 'Delete', true)) { await api('/api/owner/email/templates/' + t.id, { method: 'DELETE', body: {} }); st.templates = st.templates.filter((x) => x.id !== t.id); paintRows(); } } }, 'Delete')));
    const paintRows = () => {
      const sys = st.templates.filter((t) => t.system), prem = st.templates.filter((t) => t.premade && !t.system), mine = st.templates.filter((t) => !t.premade && !t.system);
      rows.replaceChildren(
        ...(sys.length ? [h('h4', { style: 'margin:4px 0 2px' }, 'Security code emails'), h('p', { class: 'muted small', style: 'margin:0 0 6px' }, 'The emails that carry a code: the one people get when they change a protected setting, and the one you get to confirm an owner action. Edit them in the builder. They are always sent with a code, and they can be reset but not deleted.'), ...sys.map(mrow)] : []),
        ...(prem.length ? [h('h4', { style: 'margin:4px 0 2px' }, 'Premade'), h('p', { class: 'muted small', style: 'margin:0 0 6px' }, 'Made by Rex from your updates, with the page links inside. They change by themselves after each update until you edit one by hand. You choose when to send them.'), ...prem.map(mrow)] : []),
        h('h4', { style: 'margin:14px 0 2px' }, 'Your emails'),
        ...(mine.length ? mine.map(mrow) : [h('p', { class: 'muted' }, 'No saved emails of your own yet. Press "New email" to design one.')]));
    };
    async function sendDialog(t) {
      const aud = h('select', {}, [...st.tags.map((x) => ['tag:' + x.id, 'People with tag: ' + x.name + ' (' + (A.tags[x.id] || 0) + ')']), ['everyone', 'Everyone except people who unsubscribed (' + A.everyone + ')'], ['essential', 'Essential: everyone, even if they unsubscribed (' + (A.everyone + A.off) + ')'], ['people', 'Specific people (Discord IDs or email addresses)'], ['test', 'A test to one address']].map(([v, n]) => h('option', { value: v }, n)));
      if (t.send_to && [...aud.options].some((op) => op.value === t.send_to)) aud.value = t.send_to;
      const ids = h('textarea', { rows: 3, placeholder: 'Discord IDs or email addresses, one per line', hidden: true }), to = h('input', { type: 'email', placeholder: 'you@example.com', hidden: true });
      aud.addEventListener('change', () => { ids.hidden = aud.value !== 'people'; to.hidden = aud.value !== 'test'; });
      const bar = h('div', { class: 'track', hidden: true }, h('i', { style: 'width:0%' })), msg = h('div', { class: 'hint', role: 'status' });
      const go = h('button', { class: 'btn', type: 'button' }, 'Send now'), close = h('button', { class: 'btn ghost', type: 'button' }, 'Close');
      const box = h('div', { class: 'mail-modal' }, h('div', { class: 'frame' }, h('h3', {}, 'Send "' + t.name + '"'), h('p', { class: 'muted small' }, 'People with no email on file are skipped. Today: ' + st.sent_today + ' of ' + st.cap + ' sends used. Keep this page open while it sends.'), h('div', { class: 'stack' }, field('Who gets it', aud), ids, to), h('div', { style: 'display:flex;gap:10px;margin-top:12px' }, go, close), bar, msg));
      close.onclick = () => box.remove();
      go.onclick = async () => {
        go.disabled = true; bar.hidden = false; let cid = null, last = null;
        try {
          for (let i = 0; i < 500; i++) {
            last = await api('/api/owner/email/send', { method: 'POST', body: { cid, tpl: t.id, audience: aud.value, users: ids.value.split(/[\s,]+/).filter(Boolean), test_to: to.value } });
            cid = last.cid; bar.firstChild.style.width = Math.round(last.pos / last.total * 100) + '%';
            msg.textContent = 'Sent ' + last.sent + ' of ' + last.total + (last.failed ? ' (' + last.failed + ' failed)' : '') + '...';
            if (last.done || last.paused) break;
          }
          msg.textContent = last.done ? 'Done. Sent ' + last.sent + ', failed ' + last.failed + '.' : 'Stopped at the daily limit after ' + last.sent + ' emails. Send the rest tomorrow.';
        } catch (e) { msg.textContent = e.message; }
        go.disabled = false;
      };
      document.body.append(box);
    }
    paintRows();
    const gen = h('div', { class: 'chips' }, h('a', { class: 'chip', href: '/email-builder?new=announce' }, 'New announcement'), h('a', { class: 'chip', href: '/email-builder?new=followup' }, 'Follow Up template'), h('a', { class: 'chip', href: '/email-builder?new=templates' }, 'Pick a template'));
    wrap.append(h('div', { class: 'frame' }, h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap' }, h('h3', { style: 'margin:0' }, 'Saved emails'), h('a', { class: 'btn', href: '/email-builder' }, 'New email')),
      h('p', { class: 'muted small' }, 'Each email remembers who gets it and when it goes out. Emails go to everyone with an email on file, unless they turned emails off. ' + A.everyone + ' can get emails now, ' + A.off + ' turned them off, ' + A.no_email + ' have no email on file.'), h('div', { class: 'muted small' }, 'Start an email:'), gen, rows, statusLine));
    wrap.append(tagsCard());

    // 3. history
    if (st.campaigns.length) wrap.append(h('div', { class: 'frame' }, h('h3', {}, 'Recent sends'), h('table', { class: 'tbl' }, h('tbody', {}, st.campaigns.map((c) => h('tr', {}, h('td', {}, c.name || c.subject), h('td', {}, c.sent + '/' + c.total + (c.failed ? ' (' + c.failed + ' failed)' : '')), h('td', { class: 'muted' }, timeAgo(c.started))))))));
    return wrap;
  }

  /* ---- website */
  function websiteTab(site) {
    const maint = site.maint || site.maintenance || {}, status = h('div', { class: 'hint', role: 'status' });
    const themes = [['normal', 'Normal', 'The standard Rex look.'], ['halloween', 'Halloween', 'A completely separate spooky layout.'], ['christmas', 'Christmas', 'Snow, lights and a winter layout.']];
    let theme = site.theme || 'normal';
    const cards = h('div', { class: 'theme-grid' });
    const paintThemes = () => cards.replaceChildren(...themes.map(([id, name, d]) => h('button', { type: 'button', class: 'theme-card t-' + id + (theme === id ? ' on' : ''), 'aria-pressed': String(theme === id), onclick: () => { theme = id; paintThemes(); } }, h('b', {}, name), h('span', {}, d))));
    paintThemes();
    const mOn = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-checked': String(!!maint.on) });
    mOn.addEventListener('click', () => mOn.setAttribute('aria-checked', String(mOn.getAttribute('aria-checked') !== 'true')));
    const mTitle = h('input', { type: 'text', maxlength: 80, placeholder: "We'll be right back" }), mDesc = h('textarea', { maxlength: 300, placeholder: "We're currently under maintenance. Please try again later." });
    mTitle.value = maint.title || ''; mDesc.value = maint.desc || '';
    const support = h('input', { type: 'url', maxlength: 200, placeholder: 'https://discord.gg/...' });
    support.value = site.support_url || '';
    const mainUrl = h('input', { type: 'url', maxlength: 200, placeholder: 'https://rex.disapp.workers.dev' }); mainUrl.value = site.primary_url || '';
    const altUrls = h('textarea', { rows: 2, placeholder: 'One extra address per line (these also work)' }); altUrls.value = (site.alt_urls || []).join('\n');
    const urlBox = h('div', { class: 'stack-sm' },
      h('label', {}, 'Main website address', mainUrl),
      h('label', {}, 'Other addresses that also work', altUrls),
      h('p', { class: 'muted small' }, 'Both addresses open the site and log in. The main one goes in emails, the sitemap and the bot\'s links. Add the new login address in the Discord Developer Portal first. You are on ' + location.origin + ' now.'));
    const BETAS = [['email', 'Email updates', 'Gmail emails with a full drag-and-drop email builder, saved emails and automatic sending.'], ['support', 'Website support tickets', 'Automatic help chat that can escalate to a real ticket in the support server.'], ['pages', 'Custom pages', 'Pages you design yourself that live at /pages/name (for example a Learn more page), built in the same editor as emails.'], ['builder', 'Custom commands and events', 'The block builder on every server dashboard.']];
    const beta = Object.assign({ email: 'off', support: 'off', builder: 'off', pages: 'off' }, site.beta || {});
    const testers = h('textarea', { rows: 3, placeholder: 'Discord user IDs, one per line' }); testers.value = (site.testers || []).join('\n');
    const HOWTO = {
      pages: ['Off: every /pages/ link shows Page not found.', 'Testing: only owners and testers can open pages (and see the Pages tab).', 'On: anyone with the link can open the pages.', 'You: this page gets a Pages tab to add, edit, remove pages and copy their links.'],
      builder: ['Off: nobody sees it.', 'Testing: only the user IDs in the box below see Custom commands and Events.', 'On: every server with Premium or higher sees it.', 'Where: open a server, then Commands (or Events) in the side menu.'],
      support: ['Off: the Support page does not exist.', 'Testing: only the testers see Support in the menu and on their profile.', 'On: everybody can open /support, chat with the helper and escalate to a real ticket.', 'You: this page gets a Support tab with every conversation, where you can read, reply, close and reopen.'],
      email: ['Off: nothing is shown.', 'Testing: only testers see the Email options on their profile.', 'On: everybody gets your emails unless they turn them off on their profile.', 'You: this page gets an Email tab to connect Gmail, design emails, send them or set them to go out automatically. Owners and people with no email on file are skipped.'],
    };
    const open = {};
    const betaBox = h('div', { class: 'beta-list' });
    const paintBeta = () => betaBox.replaceChildren(...BETAS.map(([k, name, d]) => h('div', { class: 'beta-row' },
      h('div', {}, h('b', {}, name, ' ', h('button', { type: 'button', class: 'info-btn', 'aria-label': 'How to use ' + name, 'aria-expanded': String(!!open[k]), onclick: () => { open[k] = !open[k]; paintBeta(); } }, 'i')), h('div', { class: 'muted small' }, d),
        open[k] ? h('ul', { class: 'howto' }, HOWTO[k].map((x) => h('li', {}, x))) : null),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': name }, ['off', 'testing', 'on'].map((st) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(beta[k] === st), onclick: () => { beta[k] = st; paintBeta(); } }, st[0].toUpperCase() + st.slice(1)))))));
    paintBeta();
    const save = async () => {
      status.textContent = 'Saving...';
      try {
        await api('/api/owner/site', { method: 'PUT', body: { theme, beta, testers: testers.value.split(/[\s,]+/).filter(Boolean), maint: { on: mOn.getAttribute('aria-checked') === 'true', title: mTitle.value, desc: mDesc.value }, support_url: support.value, primary_url: mainUrl.value.trim(), alt_urls: altUrls.value.split(/\s+/).filter(Boolean) } });
        try { await fetch('/api/site', { cache: 'reload' }); } catch (e) { /* ignore */ }
        status.textContent = 'Saved. Visitors see this within about 15 seconds.';
        try { localStorage.setItem('rex-site-theme', theme); } catch (e) { /* ignore */ }
        status.textContent = 'Saved. Reloading...';
        setTimeout(() => location.reload(), 500);
      } catch (e) { status.textContent = e.message; }
    };
    return h('div', { class: 'stack' },
      h('div', { class: 'frame' }, h('h3', {}, 'Website theme'), h('p', { class: 'muted small' }, 'Changes the look for everyone, with no code change.'), cards),
      h('div', { class: 'slab' }, h('div', { style: 'display:flex;gap:14px;align-items:center' }, mOn, h('div', {}, h('b', {}, 'Maintenance mode'), h('div', { class: 'muted small' }, 'Covers the whole site with the logo, a title and a message. Owners can still log in at /owner.'))),
        h('div', { class: 'row-1', style: 'margin-top:14px' }, field('Title', mTitle), field('Message', mDesc))),
      h('div', { class: 'frame' }, h('h3', {}, 'Beta features'), h('p', { class: 'muted small' }, 'Off hides a feature. Testing shows it only to owners and the testers below. On shows it to everyone.'), betaBox,
        h('label', { class: 'lbl', style: 'margin-top:14px' }, 'Testers'), testers),
      h('div', { class: 'well' }, h('h3', {}, 'Support server link'), h('p', { class: 'muted small' }, 'Where every "Join our support server" button goes on the website. Leave empty for the default. To change the link in the bot, use the owner tools tab.'), support),
      h('div', { class: 'well' }, h('h3', {}, 'Website address'), urlBox),
      h('div', {}, h('button', { class: 'btn', type: 'button', onclick: save }, 'Save website settings'), status));
  }

  /* ---- servers */
  async function serversTab() {
    const d = await api('/api/owner/servers');
    const q = h('input', { type: 'search', placeholder: 'Search servers', 'aria-label': 'Search servers' });
    const list = h('div', { class: 'ledger' });
    const draw = () => {
      const f = q.value.trim().toLowerCase();
      const rows = d.servers.filter((s) => !f || (s.name || '').toLowerCase().includes(f) || s.id.includes(f) || (s.owner || '').toLowerCase().includes(f));
      list.replaceChildren(...rows.map((s) => h('a', { class: 'tr-item', href: '/server?id=' + s.id },
        guildIcon({ name: s.name || '?', icon_url: s.icon_url }), h('div', { class: 'grow' }, h('b', {}, s.name || s.id), h('div', { class: 'muted small' }, fmtNum(s.members) + ' members  -  owner ' + (s.owner || 'unknown'))),
        s.blacklisted ? h('span', { class: 'badge bad' }, 'Blacklisted') : null, s.tier !== 'free' ? tierBadge(s.tier) : null)), rows.length ? null : h('p', { class: 'muted center' }, 'No servers match.'));
    };
    q.addEventListener('input', draw); draw();
    return h('div', { class: 'stack' }, h('div', { class: 'muted' }, d.servers.length + ' servers'), q, list);
  }

  /* ---- users */
  async function usersTab() {
    const d = await api('/api/owner/users');
    const q = h('input', { type: 'search', placeholder: 'Search by name, ID or email', 'aria-label': 'Search users' });
    const list = h('div', { class: 'ledger' }), detail = h('div', {});
    const draw = () => {
      const f = q.value.trim().toLowerCase();
      const rows = d.users.filter((u) => !f || (u.name || '').toLowerCase().includes(f) || (u.username || '').toLowerCase().includes(f) || u.id.includes(f) || (u.email || '').toLowerCase().includes(f)).slice(0, 100);
      list.replaceChildren(...rows.map((u) => h('button', { type: 'button', class: 'tr-item', onclick: () => open(u.id) },
        h('img', { class: 'av', src: u.avatar_url, alt: '', width: 36, height: 36 }), h('div', { class: 'grow' }, h('b', {}, u.name), h('div', { class: 'muted small' }, '@' + u.username + '  -  last login ' + timeAgo(u.last_login))), h('span', { class: 'muted small' }, u.servers + ' servers'))));
    };
    async function open(id) {
      detail.replaceChildren(h('div', { class: 'skel', style: 'height:140px' }));
      detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
      try {
        const r = await api('/api/owner/user?id=' + encodeURIComponent(id));
        const u = r.user, p = r.profile;
        const msg = h('textarea', { maxlength: 1800, placeholder: 'Message to send as a DM from Rex' }), out = h('div', { class: 'result-box', hidden: true });
        detail.replaceChildren(h('div', { class: 'frame stack' },
          h('div', { style: 'display:flex;gap:14px;align-items:center' }, h('img', { class: 'av', src: u.avatar_url, alt: '', width: 56, height: 56 }), h('div', {}, h('h3', { style: 'margin:0' }, u.name), h('div', { class: 'muted small' }, '@' + u.username + '  -  ' + u.id))),
          h('table', { class: 'tbl' }, h('tbody', {},
            h('tr', {}, h('td', {}, 'Email'), h('td', {}, u.owner ? 'Hidden (Rex owner)' : u.email || 'Not shared')), h('tr', {}, h('td', {}, 'First seen'), h('td', {}, fmtDate(u.first_seen))),
            h('tr', {}, h('td', {}, 'Last login'), h('td', {}, timeAgo(u.last_login) + ' (' + u.logins + ' logins)')),
            h('tr', {}, h('td', {}, 'Website XP'), h('td', {}, p ? fmtNum(p.web_xp || 0) : 'Not loaded yet')),
            h('tr', {}, h('td', {}, 'Total XP'), h('td', {}, p ? fmtNum(p.servers.reduce((a, s) => a + s.xp, 0)) : 'Not loaded yet')))),
          h('div', {}, h('b', {}, 'Servers they can manage (' + r.managed.length + ')'), h('div', { class: 'chips', style: 'margin-top:8px' }, r.managed.map((g) => h('a', { class: 'chip', href: g.bot_present ? '/server?id=' + g.id : null, title: g.bot_present ? 'Open' : 'Rex is not in this server' }, g.name)))),
          h('div', {}, h('label', { class: 'lbl' }, 'Send a DM through Rex'), msg, h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn', type: 'button', onclick: () => { if (msg.value.trim()) sendOp('dm', '', { uid: u.id, text: msg.value }, out); } }, 'Send DM')), out)));
      } catch (e) { detail.replaceChildren(h('p', { class: 'muted' }, e.message)); }
    }
    q.addEventListener('input', draw); draw();
    return h('div', { class: 'stack' }, h('div', { class: 'muted' }, (d.users.length === 1 ? '1 person has' : d.users.length + ' people have') + ' logged in'), q, detail, list);
  }

  /* ---- audit */
  async function adventTab() {
    const d = await api('/api/owner/advent');
    const post = async (body, ok) => { try { const r = await api('/api/owner/advent', { method: 'POST', body }); if (ok) toast(ok, 'ok'); render(); return r; } catch (e) { toast(e.message, 'bad'); return null; } };
    const st = d.state, fmt = (t) => t ? new Date(t * 1000).toLocaleString() : 'n/a';
    const day = h('input', { type: 'number', min: 1, max: 26, value: st.day || new Date().getDate(), style: 'width:90px' });
    const hrs = h('input', { type: 'number', min: 0.1, step: 0.5, value: 24, style: 'width:90px' });
    const prev = h('div', { class: 'muted small' });
    const top = Object.entries((d.stats && d.stats.prizes) || {}).sort((a, b) => b[1] - a[1]).slice(0, 12);
    return h('div', { class: 'stack' },
      h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'Advent calendar: ' + (st.on ? 'ON (door ' + st.day + (st.day > 25 ? ', finale' : '') + ')' : 'OFF')),
        h('p', { class: 'muted small', style: 'margin:0' }, st.on && st.next_at ? 'Next door opens ' + fmt(st.next_at) : 'Turn it on when the Christmas theme is on. Rex DMs the owners on November 30th as a reminder' + (d.cfg.dm_sent ? ' (already sent).' : '.')),
        h('div', { class: 'row-b' },
          h('button', { class: 'btn', type: 'button', onclick: () => post({ op: 'start' }, 'Started on today\'s date') }, 'Quick start (match today)'),
          st.on ? h('button', { class: 'btn ghost', type: 'button', onclick: () => post({ op: 'off' }, 'Turned off') }, 'Turn off') : h('button', { class: 'btn ghost', type: 'button', onclick: () => post({ op: 'on' }, 'Turned on') }, 'Turn on'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => post({ op: 'end' }, 'Showing the Merry Christmas card') }, 'Show Merry Christmas card'))),
      h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'Set the day by hand'),
        h('p', { class: 'muted small', style: 'margin:0' }, 'Pick which door it is now (1 to 25, 26 = finale) and how many hours until the next one unlocks. Doors then open every 24 hours after that. The website and the Discord message update on their own.'),
        h('div', { class: 'row-b' }, h('label', {}, 'Day ', day), h('label', {}, 'Next door in (hours) ', hrs), h('button', { class: 'btn', type: 'button', onclick: () => post({ op: 'set', day: +day.value, in_hours: +hrs.value, on: true }, 'Saved') }, 'Set'))),
      h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'Testing'),
        h('div', { class: 'row-b' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await post({ op: 'preview', day: st.day || 1 }); if (r) prev.textContent = 'Twenty rolls: ' + r.rolls.map((p) => p.name).join(', '); } }, 'Roll 20 times (no claim)'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => post({ op: 'undo_me', day: st.day || 1 }, 'Your claim for today was cleared') }, 'Clear my claim for today')), prev),
      h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'Stats'), h('p', { class: 'muted small', style: 'margin:0' }, d.finale.total + ' doors opened by ' + d.finale.people + ' people. Discord messages kept up to date: ' + d.msgs + '.'),
        top.length ? h('p', { class: 'small', style: 'margin:0' }, top.map(([k, n]) => k + ' × ' + n).join(' · ')) : null,
        d.hub_error ? h('p', { class: 'small', style: 'margin:0;color:#ff8a8a' }, 'Hub problem (falling back to KV): ' + d.hub_error) : null,
        h('p', { class: 'small muted', style: 'margin:0' }, 'Post the Discord message with /messages → Advent calendar (official server, owners only).')));
  }

  /* ---- website bans and automatic restrictions */
  async function restrictionsTab() {
    const box = h('div', { class: 'stack' }), list = h('div', { class: 'stack' });
    const uid = h('input', { placeholder: 'Discord user ID', inputmode: 'numeric', maxlength: 25 });
    const name = h('input', { placeholder: 'Name (for your own notes)', maxlength: 60 });
    const reason = h('input', { placeholder: 'Reason (the person sees this)', maxlength: 300 });
    const days = h('input', { type: 'number', min: 0, max: 3650, value: 0, 'aria-label': 'Days (0 = until staff lift it)' });
    const appeal = h('input', { type: 'checkbox' });
    const say = (m, k) => toast(m, k);
    async function post(body) { try { await api('/api/owner/restrictions', { method: 'POST', body }); await load(); } catch (e) { say(e.message, 'bad'); } }
    const when = (t) => (t ? new Date(t * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'no end');
    async function load() {
      const d = await api('/api/owner/restrictions');
      list.replaceChildren(...(d.items.length ? d.items.map((r) => h('div', { class: 'well stack' },
        h('div', {}, h('b', {}, '#' + r.id), ' ', r.kind === 'site_ban' ? 'Website ban' : 'Automatic restriction', ' \u00b7 ', r.scope === 'connection' ? 'a connection' : (r.name || '') + ' (' + r.uid + ')', ' \u00b7 ', r.live ? 'ACTIVE' : r.status),
        h('div', { class: 'muted small' }, r.reason, ' \u00b7 by ', r.by || 'Rex', ' \u00b7 ', when(r.at), ' \u2192 ', when(r.until), ' \u00b7 ', r.review === 'final' ? 'decision finalised' : 'under review', ' \u00b7 ', r.appeal ? 'can be appealed' : 'cannot be appealed'),
        r.live ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          h('button', { class: 'btn sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Lift #' + r.id + '?', 'They can use the website again straight away.', 'Lift')) post({ op: 'lift', id: r.id }); } }, 'Lift'),
          r.review !== 'final' ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => post({ op: 'final', id: r.id }) }, 'Finalise decision') : null,
          r.scope !== 'connection' ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => post({ op: 'appeal', id: r.id, on: !r.appeal }) }, r.appeal ? 'Make not appealable' : 'Allow appeal') : null,
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { const v = prompt('Extend for how many days from now?', '7'); if (v) post({ op: 'extend', id: r.id, days: Number(v) }); } }, 'Extend')) : null))
        : [h('p', { class: 'muted' }, 'Nothing here yet. Automatic restrictions from attacks show up here too.')]));
    }
    box.append(h('div', { class: 'well stack' }, h('h3', {}, 'Ban someone from the website'),
      h('p', { class: 'muted small' }, 'They are sent to /restricted on every page and can only log out. This is separate from bot blacklists. Automatic restrictions (attacks) appear below and run out by themselves unless you extend them.'),
      field('Discord user ID', uid), field('Name', name), field('Reason', reason), field('Days (0 = until you lift it)', days),
      h('label', { class: 'row', style: 'gap:8px;align-items:center' }, appeal, 'They can appeal this (otherwise it says it cannot be appealed)'),
      h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (!(await rexDialog.confirm('Ban this account from the website?', 'They will see your reason and punishment ID.', 'Ban', true))) return; await post({ op: 'ban', uid: uid.value.trim(), name: name.value, reason: reason.value, days: Number(days.value) || 0, appeal: appeal.checked }); uid.value = reason.value = ''; } }, 'Ban from website')),
      h('h3', {}, 'Website bans and restrictions'), list);
    await load();
    return box;
  }

  async function transactionsTab() {
    const d = await api('/api/owner/boosts');
    const NAME = { premium: 'Premium', priority: 'Priority', ultra: 'Ultra' }, RANK = { premium: 1, priority: 2, ultra: 3 };
    const fmt = (iso) => { const t = Date.parse(iso || ''); return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'n/a'; };
    const give = async (t, tier) => {
      if (!await rexDialog.confirm('Give ' + (t.name || t.uid) + ' ' + NAME[tier] + ' forever?', 'Their boost ' + t.id + (t.gname ? ' on ' + t.gname : '') + ' gets ' + NAME[tier] + ' with no end date. It stays even if the boost is refunded. Rex applies it within a minute.', 'Give it')) return;
      try { await api('/api/owner/boosts', { method: 'POST', body: { op: 'upgrade', id: t.id, tier } }); toast('Queued. Rex applies it shortly.', 'ok'); render(); } catch (e) { toast(e.message, 'bad'); }
    };
    const q = h('input', { type: 'search', placeholder: 'Search name, id or server', style: 'max-width:280px' });
    const list = h('div', { class: 'stack' });
    const draw = () => {
      const needle = q.value.trim().toLowerCase();
      const rows = d.rows.filter((t) => !needle || [t.id, t.name, t.uid, t.gname].join(' ').toLowerCase().includes(needle));
      list.replaceChildren(...(rows.length ? rows.map((t) => {
        const queued = d.queued.includes(t.id);
        const better = ['premium', 'priority', 'ultra'].filter((x) => RANK[x] > RANK[t.tier]);
        return h('div', { class: 'frame stack', style: 'gap:6px' },
          h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' },
            h('b', {}, NAME[t.tier] + ' · ' + t.boosts + ' boost' + (t.boosts > 1 ? 's' : '')), h('span', { class: 'badge' }, t.status),
            t.permanent ? h('span', { class: 'badge tier-ultra' }, 'Forever') : null, queued ? h('span', { class: 'badge warn' }, 'Upgrade queued') : null,
            h('span', { class: 'muted small' }, t.id)),
          h('div', { class: 'small' }, (t.name || 'Unknown') + ' (' + t.uid + ')' + (t.gname ? ' · server: ' + t.gname : ' · server not chosen yet')),
          h('div', { class: 'muted small' }, 'Boosted ' + fmt(t.at) + ' · ' + (t.permanent ? 'never expires' : 'expires ' + fmt(t.exp)) + (t.emailed ? ' · receipt emailed' : '') + (t.warned ? ' · 3-day reminder sent' : '') + (t.merged_from && t.merged_from.length ? ' · merged from ' + t.merged_from.join(', ') : '')),
          (t.history && t.history.length) ? h('div', { class: 'muted small' }, t.history.slice(-4).map((x) => fmt(x.t) + ': ' + x.e).join(' | ')) : null,
          better.length && !queued ? h('div', { class: 'row-b' }, h('span', { class: 'small muted' }, 'Give a better tier forever:'), ...better.map((x) => h('button', { class: 'btn ghost sm', type: 'button', onclick: () => give(t, x) }, NAME[x]))) : null);
      }) : [h('p', { class: 'muted' }, d.rows.length ? 'Nothing matches that search.' : 'No boosts yet. They appear here as soon as someone boosts the official server.')]));
    };
    q.addEventListener('input', draw); draw();
    return h('div', { class: 'stack' },
      h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'Transactions'),
        h('p', { class: 'muted small', style: 'margin:0' }, 'Every boost reward is recorded here (newest first). Payments will be recorded here too later. Email addresses are never shown or stored on the website.'), q),
      list);
  }

  async function developersTab() {
    const d = await api('/api/owner/developers');
    const ops = async (uid, op) => { try { await api('/api/owner/developers', { method: 'POST', body: { uid, op } }); toast('Done', 'ok'); render(); } catch (e) { toast(e.message, 'bad'); } };
    const label = { pending: 'Waiting', approved: 'Approved', denied: 'Denied', revoked: 'Revoked' };
    const people = d.developers.length ? d.developers.map((p) => h('div', { class: 'frame', style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' },
      h('div', { class: 'grow' }, h('b', {}, p.n || p.uid), ' ', h('span', { class: 'muted small' }, '@' + (p.u || '') + ' - ' + (label[p.s] || p.s)), p.w ? h('div', { class: 'muted small' }, 'Why: ' + p.w) : null),
      p.s !== 'approved' ? h('button', { class: 'btn', type: 'button', onclick: () => ops(p.uid, 'approve') }, 'Approve') : null,
      p.s === 'pending' ? h('button', { class: 'btn ghost', type: 'button', onclick: () => ops(p.uid, 'deny') }, 'Deny') : null,
      p.s === 'approved' ? h('button', { class: 'btn ghost', type: 'button', onclick: () => ops(p.uid, 'revoke') }, 'Revoke') : null)) : [h('p', { class: 'muted' }, 'Nobody has asked yet.')];
    const helps = d.help.length ? d.help.map((x) => h('div', { class: 'frame stack' },
      h('div', {}, h('b', {}, x.name), ' ', h('span', { class: 'muted small' }, 'server ' + x.gid + (x.done ? ' - done' : ''))), h('div', {}, x.desc), x.want ? h('div', { class: 'muted small' }, 'Wants: ' + x.want) : null,
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        x.scan_len ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { try { const r = await api('/api/owner/developers/help?id=' + x.id); await navigator.clipboard.writeText(JSON.stringify(r, null, 1)); toast('Copied the request and scan data', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, 'Copy scan data (' + x.scan_len + ' chars)') : null,
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { try { await api('/api/owner/developers/help', { method: 'POST', body: { id: x.id, done: !x.done } }); render(); } catch (e) { toast(e.message, 'bad'); } } }, x.done ? 'Mark open' : 'Mark done')))) : [h('p', { class: 'muted' }, 'No help requests.')];
    return h('div', { class: 'stack' }, h('h2', {}, 'Roblox developers'), h('p', { class: 'muted small' }, 'People you approve can open the Developer page. They also need Ultra and admin on the server they link.'), ...people, h('h3', {}, 'Help requests'), ...helps);
  }

  async function auditTab() {
    const d = await api('/api/owner/audit');
    if (!d.items.length) return h('div', { class: 'well center' }, h('p', { class: 'muted', style: 'margin:0' }, 'Nothing has been recorded yet.'));
    return h('div', { class: 'ledger' }, d.items.map((a) => h('div', { class: 'tr-item' }, h('div', { class: 'grow' }, h('b', {}, a.summary), h('div', { class: 'muted small' }, a.by + '  -  ' + timeAgo(a.t))), h('span', { class: 'badge' }, a.op))));
  }

  /* ---- health */
  function hubUse(u) {
    if (!u || !u.use) return 'Not available (the Hub is off or not reachable)';
    const total = Object.values(u.use).reduce((a, b) => a + b, 0), pct = Math.round(total / 1000) / 1;   // free plan: 100,000 a day
    const parts = Object.entries(u.use).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + fmtNum(v)).join(', ');
    return fmtNum(total) + ' of 100,000 free (' + pct + '%)  ·  ' + parts;
  }
  async function healthTab() {
    const d = await api('/api/admin/health'), s = d.stats || {};
    const ok = (v) => h('span', { class: 'badge ' + (v ? 'good' : 'bad') }, v ? 'OK' : 'Missing');
    return h('div', { class: 'stack' },
      h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('b', {}, d.online ? 'Online' : 'Offline'), h('span', {}, 'Bot')),
        h('div', { class: 'stat' }, h('b', {}, fmtNum(d.synced_guilds)), h('span', {}, 'Servers synced')),
        h('div', { class: 'stat' }, h('b', {}, fmtNum(d.pending_changes)), h('span', {}, 'Queued changes')),
        h('div', { class: 'stat' }, h('b', {}, s.latency_ms != null ? Math.round(s.latency_ms) + ' ms' : '-'), h('span', {}, 'Latency'))),
      h('div', { class: 'well' }, h('table', { class: 'tbl' }, h('tbody', {},
        h('tr', {}, h('td', {}, 'Discord login'), h('td', {}, ok(d.config.discord_login))), h('tr', {}, h('td', {}, 'Bot API key'), h('td', {}, ok(d.config.bot_api_key))),
        h('tr', {}, h('td', {}, 'Owner IDs'), h('td', {}, ok(d.config.owner_id))), h('tr', {}, h('td', {}, 'Settings schema synced'), h('td', {}, ok(d.schema_synced))),
        h('tr', {}, h('td', {}, 'Last heartbeat'), h('td', {}, s.ts ? timeAgo(s.ts) : 'Never')),
        h('tr', {}, h('td', {}, 'Hub requests today'), h('td', {}, hubUse(d.hub_usage))),
        h('tr', {}, h('td', {}, 'Hub, last 7 days'), h('td', {}, d.hub_usage && d.hub_usage.history ? d.hub_usage.history.map((x) => x[0].slice(5) + ': ' + fmtNum(x[1])).join('   ') : '-')),
        h('tr', {}, h('td', {}, 'Tiers'), h('td', {}, Object.entries(d.tier_counts).map(([k, v]) => k + ': ' + v).join('   ')))))));
  }

  const WL_PICS = ['home', 'servers', 'server-welcome', 'server-groups', 'server-tickets', 'profile', 'support', 'premium', 'ill-add-bot', 'ill-ticket', 'ill-ticket-chan', 'ill-invite', 'ill-forward'];
  async function welcomeTab() {
    const saved = (await api('/api/owner/welcome')).content;
    const base = saved && saved.sections && saved.sections.length ? saved : Welcome.DEFAULT;
    const doc = JSON.parse(JSON.stringify({ team: base.team || Welcome.DEFAULT.team, sections: base.sections }));
    const wrap = h('div', { class: 'stack' }), list = h('div', { class: 'stack' }), prev = h('div', {});
    let lastTa = null;
    const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'section';
    const field = (label, el) => h('label', { class: 'eb-f' }, h('span', {}, label), el);
    const teamTitle = h('input', { type: 'text', maxlength: 90, value: doc.team.title, oninput: (e) => { doc.team.title = e.target.value; } });
    const teamText = h('textarea', { rows: 7, maxlength: 3000, oninput: (e) => { doc.team.text = e.target.value; } }); teamText.value = doc.team.text;
    function paint() {
      list.replaceChildren(...doc.sections.map((s, i) => {
        const ta = h('textarea', { rows: 10, maxlength: 12000, onfocus: () => { lastTa = ta; }, oninput: (e) => { s.body = e.target.value; } }); ta.value = s.body;
        const move = (d) => () => { const j = i + d; if (j < 0 || j >= doc.sections.length) return; [doc.sections[i], doc.sections[j]] = [doc.sections[j], doc.sections[i]]; paint(); };
        return h('details', { class: 'well', open: false }, h('summary', {}, h('b', {}, (i + 1) + '. ' + s.title), h('span', { class: 'muted small' }, '  #' + s.id + (s.group ? ' · ' + s.group : ''))),
          h('div', { class: 'row-2' }, field('Title', h('input', { type: 'text', maxlength: 90, value: s.title, oninput: (e) => { s.title = e.target.value; } })), field('Group in the Jump to list', h('input', { type: 'text', maxlength: 40, value: s.group || '', oninput: (e) => { s.group = e.target.value; } }))),
          field('Text', ta),
          h('div', { class: 'row-actions' }, sel2([['', 'Insert a picture…'], ...WL_PICS.map((p) => [p, p])], () => '', (v) => { if (!v) return; const cap = prompt_('Caption (use "1 thing, 2 thing" to explain numbers)', ''); if (cap === null) return; ta.value += (ta.value ? '\n\n' : '') + '![' + cap + '](/img/welcome/' + v + '.png)'; s.body = ta.value; }),
            h('button', { class: 'btn ghost sm', type: 'button', onclick: move(-1) }, '↑ Up'), h('button', { class: 'btn ghost sm', type: 'button', onclick: move(1) }, '↓ Down'),
            h('button', { class: 'btn danger sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Remove this section?', 'Links to it (#' + s.id + ') will stop jumping anywhere.', 'Remove', true)) { doc.sections.splice(i, 1); paint(); } } }, 'Remove')));
      }));
    }
    const prompt_ = (q, d) => window.prompt(q, d);
    paint();
    const save = async () => {
      try {
        doc.sections.forEach((s) => { s.id = s.id || slug(s.title); });
        await api('/api/owner/welcome', { method: 'PUT', body: doc }); toast('Saved. /welcome is updated.', 'good');
      } catch (e) { toast(e.message, 'bad'); }
    };
    wrap.append(h('div', { class: 'frame' }, h('h3', {}, 'Welcome guide'), h('p', { class: 'muted small' }, 'This is the public page at /welcome. Edit the team message and each section. In the text: a blank line starts a new paragraph, lines starting with "- " are bullets, "1. " are numbered steps, "> " is a tip box, "### " is a small heading, **bold**, `code` and [label](https://…) work. The support helper can point people to any section with /welcome#section-id.'),
      field('Team message title', teamTitle), field('Team message', teamText)),
      list,
      h('div', { class: 'row-actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { const t = prompt_('Name of the new section', ''); if (!t) return; let id = slug(t); while (doc.sections.some((x) => x.id === id)) id += '-2'; doc.sections.push({ id, title: t.slice(0, 90), group: 'More', body: 'Write here.' }); paint(); } }, '+ Add a section'),
        h('button', { class: 'btn', type: 'button', onclick: save }, 'Save'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { prev.replaceChildren(Welcome.render(doc)); prev.scrollIntoView({ behavior: 'smooth' }); } }, 'Preview'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => window.open('/welcome', '_blank', 'noopener') }, 'Open /welcome'),
        saved ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (!(await rexDialog.confirm('Go back to the built-in guide?', 'Your edits are removed.', 'Reset', true))) return; await api('/api/owner/welcome', { method: 'DELETE' }); toast('Reset', 'good'); render(); } }, 'Reset to the built-in guide') : null),
      prev);
    return wrap;
  }

  const sel2 = (opts, get, set) => { const el = h('select', { onchange: (e) => { set(e.target.value); } }, opts.map(([v, l]) => h('option', { value: v }, l))); el.value = get(); return el; };

  /* ---- inbox: read, sort and reply to the emails the connected Gmail account receives */
  async function inboxTab() {
    const st = await api('/api/owner/email');
    const wrap = h('div', { class: 'stack' });
    if (!st.configured || !st.connected) return h('div', { class: 'frame' }, h('h3', {}, 'Inbox'), h('p', { class: 'muted' }, 'Connect Gmail first on the Email tab.'), h('button', { class: 'btn', type: 'button', onclick: () => go('email') }, 'Go to Email'));
    if (!st.can_read) return h('div', { class: 'frame' }, h('h3', {}, 'Inbox'), h('p', { class: 'muted small' }, 'Rex can send email from ' + st.connected + ' but is not allowed to read it yet. Reconnect once and tick every box Google shows.'), connectSteps(st, 'Reconnect'));
    const gen = await MailGen.meta();
    const FOLDERS = [['INBOX', 'Inbox'], ['STARRED', 'Starred'], ['SENT', 'Sent'], ['DRAFT', 'Drafts'], ['SPAM', 'Junk'], ['TRASH', 'Trash'], ['ALL', 'All mail']];
    const listBox = h('div', { class: 'inbox-list' }), view = h('div', { class: 'inbox-view' }, h('p', { class: 'muted' }, 'Pick an email on the left.'));
    const q = h('input', { type: 'search', placeholder: 'Search (e.g. from:name, is:unread, has:attachment)', 'aria-label': 'Search mail' });
    const folderRow = h('div', { class: 'inbox-folders', role: 'tablist' }), bulkBar = h('div', { class: 'inbox-bulk', hidden: true }), userLabels = h('div', { class: 'inbox-labels' });
    let nextTok = '', query = '', cur = null, folder = 'INBOX', labelList = [], unread = {}; const picked = new Set();
    const grid = h('div', { class: 'inbox' }, h('div', { class: 'inbox-side' }, folderRow, userLabels, h('div', { class: 'inbox-tools' }, q, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => load(true) }, 'Refresh')), bulkBar, listBox), view);
    wrap.append(h('div', { class: 'frame' }, h('div', { style: 'display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center' }, h('h3', { style: 'margin:0' }, 'Inbox'), h('span', { class: 'muted small' }, st.connected)), h('p', { class: 'muted small' }, 'Only owners can see this. Emails show exactly as they were sent. Anything you do here (read, star, junk, trash, move, reply) happens in Gmail too. Trashed mail stays in Trash for 30 days, then Gmail removes it.')), grid);

    const act = async (ids, action, msg) => {
      try { await api(ids.length === 1 ? '/api/owner/email/inbox/' + ids[0] + '/act' : '/api/owner/email/inbox/bulk', { method: 'POST', body: ids.length === 1 ? { action } : { ids, action } }); if (msg) toast(msg, 'good'); return true; }
      catch (e) { toast(e.message, 'bad'); return false; }
    };
    const paintFolders = () => {
      folderRow.replaceChildren(...FOLDERS.map(([id, name]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(folder === id), class: folder === id ? 'on' : '', onclick: () => { folder = id; picked.clear(); view.replaceChildren(h('p', { class: 'muted' }, 'Pick an email on the left.')); grid.classList.remove('reading'); paintFolders(); load(true); } }, name, (unread[id] ? h('i', { class: 'badge' }, String(unread[id])) : null))));
      userLabels.replaceChildren(...(labelList.length ? [sel2([['', 'Labels…'], ...labelList.map((l) => [l.id, l.name])], () => (labelList.some((l) => l.id === folder) ? folder : ''), (v) => { if (v) { folder = v; picked.clear(); paintFolders(); load(true); } })] : []));
    };
    api('/api/owner/email/inbox/labels').then((r) => { labelList = r.labels; unread = r.unread; paintFolders(); }).catch(() => {});

    const linkify = (text) => {
      const out = [], re = /https?:\/\/[^\s<>"')]+/g; let last = 0, m;
      while ((m = re.exec(text))) { out.push(text.slice(last, m.index)); out.push(h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, m[0].length > 60 ? m[0].slice(0, 57) + '…' : m[0])); last = m.index + m[0].length; }
      out.push(text.slice(last)); return out;
    };
    const plain = (text) => {
      const cut = text.search(/\n(On .{5,160}wrote:|-{2,}\s*Original Message|From: .+\nSent: )/);
      const main = cut > 40 ? text.slice(0, cut).trim() : text, rest = cut > 40 ? text.slice(cut).trim() : '';
      return h('div', { class: 'mbox-body' }, h('div', { class: 'mbox-text' }, linkify(main)), rest ? h('details', {}, h('summary', {}, 'Show quoted text'), h('div', { class: 'mbox-text muted' }, linkify(rest))) : null);
    };
    const when = (t) => t ? new Date(t * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    function htmlFrame(tid, m, images) {
      const fr = h('iframe', { class: 'mbox-frame', title: 'Email from ' + m.from.name, sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox', src: '/api/owner/email/inbox/' + tid + '/html/' + m.id + (images ? '' : '?images=0'), loading: 'lazy' });
      fr.addEventListener('load', () => { try { const d = fr.contentDocument; fr.style.height = Math.min(Math.max(d.documentElement.scrollHeight, d.body.scrollHeight) + 8, 4000) + 'px'; } catch (e) { fr.style.height = '600px'; } });
      return fr;
    }

    function updateBulk() {
      bulkBar.hidden = !picked.size;
      if (!picked.size) return;
      const ids = () => [...picked];
      const b = (label, action, msg) => h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => { if (await act(ids(), action, msg)) { picked.clear(); load(true); } } }, label);
      bulkBar.replaceChildren(h('b', {}, picked.size + ' selected'), b('Archive', 'archive', 'Archived.'), b('Junk', 'spam', 'Moved to junk.'), b(folder === 'TRASH' ? 'Restore' : 'Trash', folder === 'TRASH' ? 'untrash' : 'trash', folder === 'TRASH' ? 'Restored.' : 'Moved to trash.'), b('Mark read', 'read'), b('Mark unread', 'unread'), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { picked.clear(); paintRows(); updateBulk(); } }, 'Clear'));
    }
    const rows = new Map();
    function paintRows() { rows.forEach((el, id) => { el.querySelector('input').checked = picked.has(id); }); }
    function row(t) {
      const cb = h('input', { type: 'checkbox', 'aria-label': 'Select', onclick: (e) => { e.stopPropagation(); cb.checked ? picked.add(t.id) : picked.delete(t.id); updateBulk(); } });
      const star = h('button', { type: 'button', class: 'star' + (t.starred ? ' on' : ''), 'aria-label': 'Star', title: 'Star', onclick: async (e) => { e.stopPropagation(); t.starred = !t.starred; star.classList.toggle('on', t.starred); star.textContent = t.starred ? '★' : '☆'; await act([t.id], t.starred ? 'star' : 'unstar'); } }, t.starred ? '★' : '☆');
      const el = h('div', { class: 'inbox-row' + (t.unread ? ' unread' : '') + (cur === t.id ? ' on' : ''), role: 'button', tabindex: '0', onclick: () => open(t.id, el), onkeydown: (e) => { if (e.key === 'Enter') open(t.id, el); } },
        h('div', { class: 'ir-check' }, cb, star), h('div', { class: 'ir-main' }, h('div', { class: 'ir-top' }, h('b', {}, (t.mine ? 'You → ' : '') + t.from.name), h('span', { class: 'muted small' }, timeAgo(t.date))),
        h('div', { class: 'ir-sub' }, t.subject), h('div', { class: 'muted small ir-snip' }, t.snippet)));
      rows.set(t.id, el); return el;
    }
    async function load(reset) {
      if (reset) { nextTok = ''; rows.clear(); listBox.replaceChildren(h('div', { class: 'skel', style: 'height:120px' })); query = q.value.trim(); updateBulk(); }
      try {
        const r = await api('/api/owner/email/inbox?folder=' + encodeURIComponent(folder) + '&q=' + encodeURIComponent(query) + (nextTok ? '&page=' + encodeURIComponent(nextTok) : ''));
        if (reset) listBox.replaceChildren();
        listBox.querySelector('.more')?.remove();
        if (!r.threads.length && reset) listBox.append(h('p', { class: 'muted', style: 'padding:12px' }, 'Nothing here.'));
        r.threads.forEach((t) => listBox.append(row(t)));
        nextTok = r.next;
        if (nextTok) listBox.append(h('button', { class: 'btn ghost sm more', type: 'button', onclick: () => load(false) }, 'Load more'));
      } catch (e) { listBox.replaceChildren(h('p', { class: 'muted', style: 'padding:12px' }, e.message)); }
    }
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') load(true); });

    async function open(id, rowEl) {
      cur = id; listBox.querySelectorAll('.inbox-row').forEach((x) => x.classList.remove('on')); if (rowEl) { rowEl.classList.add('on'); rowEl.classList.remove('unread'); }
      grid.classList.add('reading');
      view.replaceChildren(h('div', { class: 'skel', style: 'height:200px' }));
      let t; try { t = await api('/api/owner/email/inbox/' + id); } catch (e) { view.replaceChildren(h('p', { class: 'muted' }, e.message)); return; }
      const last = t.messages[t.messages.length - 1] || {}, other = [...t.messages].reverse().find((m) => !m.mine) || last;
      let images = true, textMode = false;
      const msgsBox = h('div', { class: 'mboxes' });
      const paintMsgs = () => msgsBox.replaceChildren(...t.messages.map((m) => h('div', { class: 'mbox' + (m.mine ? ' mine' : '') }, h('div', { class: 'mbox-head' }, h('b', {}, m.from.name), h('span', { class: 'muted small' }, m.from.addr ? '<' + m.from.addr + '>' : ''), h('span', { class: 'grow' }), h('span', { class: 'muted small' }, when(m.date))),
        h('div', { class: 'muted small' }, 'To: ' + (m.to || '—') + (m.cc ? '   Cc: ' + m.cc : '')),
        m.has_html && !textMode ? htmlFrame(t.id, m, images) : plain(m.text || '(no text)'),
        m.files.length ? h('div', { class: 'muted small' }, '📎 ' + m.files.map((f) => f.name).join(', ') + ' (open in Gmail to download attachments)') : null)));
      paintMsgs();
      const after = async (action, msg, stay) => { if (await act([id], action, msg)) { if (stay) open(id); else { view.replaceChildren(h('p', { class: 'muted' }, msg || 'Done.')); grid.classList.remove('reading'); load(true); } } };
      const tb = (label, onclick, cls) => h('button', { class: 'btn ghost sm ' + (cls || ''), type: 'button', onclick }, label);
      const moveSel = labelList.length ? sel2([['', 'Move to…'], ...labelList.map((l) => [l.id, l.name])], () => '', async (v) => { if (v) after('label:' + v, 'Moved.'); }) : null;
      const tools = h('div', { class: 'row-actions' },
        tb(t.trash ? 'Restore' : 'Trash', () => after(t.trash ? 'untrash' : 'trash', t.trash ? 'Restored.' : 'Moved to trash.')),
        t.spam ? tb('Not junk', () => after('notspam', 'Moved to inbox.')) : tb('Junk', () => after('spam', 'Moved to junk.')),
        t.labels.includes('INBOX') ? tb('Archive', () => after('archive', 'Archived.')) : tb('Move to inbox', () => after('inbox', 'Moved to inbox.')),
        tb(t.starred ? '★ Starred' : '☆ Star', () => after(t.starred ? 'unstar' : 'star', null, true)),
        tb('Mark unread', () => after('unread', 'Marked unread.')),
        moveSel,
        tb('Open in Gmail', () => window.open('https://mail.google.com/mail/u/0/#all/' + id, '_blank', 'noopener')));
      view.replaceChildren(
        h('div', { class: 'inbox-back' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => grid.classList.remove('reading') }, '← Back to list')),
        h('div', { class: 'inbox-head' }, h('h3', { style: 'margin:0' }, t.subject), tools),
        h('div', { class: 'row-actions' }, t.messages.some((m) => m.has_html) ? tb('Show plain text', (e) => { textMode = !textMode; e.currentTarget.textContent = textMode ? 'Show formatted email' : 'Show plain text'; paintMsgs(); }, 'tiny') : null,
          t.messages.some((m) => m.has_html) ? tb('Block images', (e) => { images = !images; e.currentTarget.textContent = images ? 'Block images' : 'Show images'; paintMsgs(); }, 'tiny') : null),
        msgsBox, composer(t, other, last));
    }

    function composer(t, other, last) {
      const box = h('div', { class: 'frame composer' });
      let mode = 'quick', base = 'dark', variant = 'classic', timer = 0;
      const quick = h('textarea', { rows: 6, maxlength: 8000, placeholder: 'Write your reply…', 'aria-label': 'Reply' });
      const fu = MailGen.followupForm(gen, () => { clearTimeout(timer); timer = setTimeout(preview, 700); });
      const preBox = h('div', { class: 'fu-preview', hidden: true });
      const seg = h('div', { class: 'seg', role: 'radiogroup' }, [['quick', 'Quick reply'], ['fu', 'Follow Up template']].map(([k, n]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === mode), onclick: () => { mode = k; seg.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', String(['quick', 'fu'][i] === mode))); paint(); } }, n)));
      const th = h('select', { 'aria-label': 'Theme', onchange: (e) => { base = e.target.value; preview(); } }, Object.entries(gen.palettes).map(([k, p]) => h('option', { value: k }, p.label)));
      const va = h('select', { 'aria-label': 'Layout', onchange: (e) => { variant = e.target.value; preview(); } }, Object.entries(gen.variants).map(([k, n]) => h('option', { value: k }, n)));
      const fuBox = h('div', { class: 'stack', hidden: true }, h('div', { class: 'row-2' }, field('Look', th), field('Layout', va)), fu.el, h('button', { class: 'btn ghost sm', type: 'button', onclick: preview }, 'Refresh preview'), preBox);
      const send = h('button', { class: 'btn', type: 'button', onclick: doSend }, 'Send reply');
      const who = other.from.name || other.from.addr;
      function paint() { quick.hidden = mode !== 'quick'; fuBox.hidden = mode !== 'fu'; if (mode === 'fu') preview(); }
      async function design() {
        const sec = fu.sections(), qm = sec.find((s) => s.key === 'quote');
        const r = await MailGen.build({ kind: 'followup', sections: sec, variant, base, subject: t.subject.replace(/^re:\s*/i, ''), quote: qm && qm.on ? (other.text || '').split('\n').filter((l) => !l.startsWith('>')).join('\n').slice(0, 600) : '' });
        return r;
      }
      async function preview() {
        if (mode !== 'fu') return;
        try {
          const r = await design(), p = await api('/api/owner/email/render', { method: 'POST', body: { design: r.design, subject: r.subject } });
          preBox.hidden = false; preBox.replaceChildren(h('iframe', { src: p.url, sandbox: '', title: 'Preview of your reply', class: 'fu-frame' }));
        } catch (e) { preBox.hidden = false; preBox.replaceChildren(h('p', { class: 'muted' }, e.message)); }
      }
      async function doSend() {
        if (!await rexDialog.confirm('Send this reply?', 'It goes to ' + who + (other.from.addr ? ' (' + other.from.addr + ')' : '') + ' from ' + st.connected + '.', 'Send')) return;
        send.disabled = true;
        try {
          const payload = mode === 'quick' ? { mode: 'quick', text: quick.value } : { mode: 'design', design: (await design()).design };
          const r = await api('/api/owner/email/inbox/' + t.id + '/reply', { method: 'POST', body: payload });
          toast('Sent to ' + (r.to.name || r.to.addr) + '.', 'good'); open(t.id);
        } catch (e) { toast(e.message, 'bad'); send.disabled = false; }
      }
      box.append(h('h4', { style: 'margin:0 0 8px' }, 'Reply to ' + who), seg, quick, fuBox, h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap' }, send, h('a', { class: 'btn ghost', href: '/email-builder?reply=' + t.id }, 'Reply in the email builder')));
      return box;
    }
    paintFolders();
    load(true);
    return wrap;
  }

  async function render() {
    pane.replaceChildren(h('div', { class: 'skel', style: 'height:160px' }));
    try {
      let node;
      if (tab === 'tools') node = toolsTab();
      else if (tab === 'website') node = websiteTab(await api('/api/owner/site'));
      else if (tab === 'servers') node = await serversTab();
      else if (tab === 'users') node = await usersTab();
      else if (tab === 'support') node = await supportTab();
      else if (tab === 'inbox') node = await inboxTab();
      else if (tab === 'email') node = await emailTab();
      else if (tab === 'pages') node = await pagesTab();
      else if (tab === 'updates') node = await updatesTab();
      else if (tab === 'welcome') node = await welcomeTab();
      else if (tab === 'restrictions') node = await restrictionsTab();
      else if (tab === 'developers') node = await developersTab();
      else if (tab === 'advent') node = await adventTab();
      else if (tab === 'transactions') node = await transactionsTab();
      else if (tab === 'audit') node = await auditTab();
      else node = await healthTab();
      pane.replaceChildren(node);
    } catch (e) { pane.replaceChildren(h('p', { class: 'muted' }, e.message)); }
  }
  drawTabs(); render();
})();
