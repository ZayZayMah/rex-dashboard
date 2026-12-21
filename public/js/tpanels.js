'use strict';
/* Ticket panels: one card per panel, plus a 5-step wizard to add or edit one.
   Step 1 type, 2 panel message and buttons, 3 welcome + names, 4 questions, 5 extras.
   Data lives in the "tpanels" setting; the bot reads it. */
(function () {
  const KINDS = [
    ['channel', 'Channel ticket', 'A private channel for each ticket, inside a category.'],
    ['thread', 'Thread ticket', 'A private thread under the channel the panel is in.'],
    ['apply_dm', 'Apply in DMs', 'Rex asks the questions in the member\'s DMs.'],
    ['apply_web', 'Apply on the website', 'The member fills in the form on the Rex website.'],
    ['modmail', 'Modmail (DM ticket)', 'The member talks to staff through DMs with Rex. Staff reply in a private channel.'],
  ];
  const KIND_NAME = Object.fromEntries(KINDS.map((k) => [k[0], k[1]]));
  const STEPS = ['Type', 'Panel', 'Buttons', 'Welcome', 'Questions', 'Extras'];
  const VARS = '{type} {username} {user} {number} {date} {server}';
  const COLORS = [['primary', 'Blue'], ['success', 'Green'], ['danger', 'Red'], ['secondary', 'Grey']];
  const SAMPLE = { type: 'billing', username: 'zay', user: 'Zay', number: '0042', date: 'today', server: 'My Server' };

  const QKINDS = [['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Dropdown (pick one)'], ['radio', 'Pick one (buttons)'], ['multi', 'Pick several (checkboxes)'], ['yesno', 'Yes / No'], ['user', 'Pick a person'], ['role', 'Pick a role'], ['channel', 'Pick a channel'], ['mention', 'Pick a person or role'], ['file', 'Upload a file']];
  const APPLY_QKINDS = QKINDS.slice(0, 3);
  const OPT_KINDS = ['choice', 'radio', 'multi'];
  const blankQ = () => ({ q: '', kind: 'short', required: true, options: [] });
  const blankBtn = (n) => ({ id: '', label: n || 'Open a ticket', emoji: '', color: 'primary', form: false, questions: [], welcome: '', name_tpl: '', desc_tpl: '', category_id: '', staff_role_id: '', ping_role_id: '', max_open: 1, what: '' });
  const blankPanel = () => ({ id: '', name: '', kind: 'channel', style: 'buttons', channel_id: '', title: 'Support Tickets', description: 'Click a button below to open a private ticket.', color: '', banner: '',
    welcome: 'Welcome {user}! Tell us how we can help.', name_tpl: '{type}-ticket-{username}', desc_tpl: '{type} ticket for {user}',
    buttons: [blankBtn()], extras: { dm_owner: false, autoclose_hours: 0, warn_hours: 0, rating: true, transcript: false, reopen: false, close_reason: true },
    apply: { max_per_person: 1, cooldown_hours: 24, accept_role: '', accept_message: '', deny_message: '' } });
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const fillName = (tpl, type, user) => String(tpl || '').replace(/\{(type|button|menu)\}/g, type || 'type').replace(/\{username\}/g, user || SAMPLE.username).replace(/\{user\}/g, SAMPLE.user)
    .replace(/\{number\}/g, SAMPLE.number).replace(/\{date\}/g, SAMPLE.date).replace(/\{server\}/g, SAMPLE.server);
  const slug = (s) => String(s || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '').replace(/-+/g, '-').slice(0, 100);

  function control(ctx) {
    const { spec, locked, draft, set, guild } = ctx;
    const dis = locked ? true : null;
    const list = () => (Array.isArray(draft[spec.key]) ? draft[spec.key] : []);
    const cats = guild.channels.filter((c) => c.type === 'category');
    const texts = guild.channels.filter((c) => c.type === 'text' || c.type === 'announcement');
    const roles = guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position);
    const root = h('div', { class: 'tpx' });
    const show = (...kids) => root.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
    let wiz = null, step = 0, idx = -1, tab = 0, err = '';

    const field = (label, el, hint) => h('label', { class: 'tt-f' }, h('span', {}, label), el, hint ? h('small', { class: 'muted' }, hint) : null);
    const text = (val, on, o) => h('input', Object.assign({ type: 'text', maxlength: 100, value: val == null ? '' : val, disabled: dis, oninput: (e) => on(e.target.value) }, o || {}));
    const area = (val, on, rows, max) => h('textarea', { rows: rows || 3, maxlength: max || 1000, disabled: dis, oninput: (e) => on(e.target.value) }, val || '');
    const sel = (opts, val, on) => { const e = h('select', { disabled: dis }, opts.map((x) => h('option', { value: x[0] }, x[1]))); e.value = String(val == null ? '' : val); e.addEventListener('change', () => on(e.value)); return e; };
    const num = (val, min, max, on) => h('input', { type: 'number', min, max, value: val, disabled: dis, oninput: (e) => { const n = parseInt(e.target.value, 10); on(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min); } });
    const toggle = (label, val, on, hint) => h('label', { class: 'tt-f', style: 'flex-direction:row;align-items:center;gap:10px' }, h('input', { type: 'checkbox', checked: !!val, disabled: dis, onchange: (e) => on(e.target.checked) }), h('span', {}, label), hint ? h('small', { class: 'muted' }, hint) : null);
    const chanSel = (list2, val, on, none) => sel([['', none || 'None']].concat(list2.map((c) => [c.id, (c.type === 'category' ? '' : '#') + c.name])), val, on);
    const roleSel = (val, on, none) => sel([['', none || 'None']].concat(roles.map((r) => [r.id, r.name])), val, on);

    function commit() {
      const next = list().map((p) => clone(p));
      const out = clone(wiz);
      if (idx >= 0) next[idx] = out; else next.push(out);
      set(spec.key, next);
    }
    function validate() {
      if (!wiz.name.trim()) return 'Give the panel a name (only you see it).';
      if (!wiz.buttons.length) return 'Add at least one button.';
      const seen = new Set();
      for (const b of wiz.buttons) {
        if (!b.label.trim()) return 'Every button needs a name.';
        if (seen.has(b.label.trim().toLowerCase())) return 'Two buttons are called "' + b.label.trim() + '".';
        seen.add(b.label.trim().toLowerCase());
      }
      if (wiz.kind.startsWith('apply') && wiz.buttons.some((b) => !b.questions.some((q) => q.q.trim()))) return 'Add at least one question to every application.';
      if (wiz.kind === 'thread' && !wiz.channel_id) return 'Pick the channel the thread tickets open under (step 2).';
      return '';
    }

    /* ---------- cards ---------- */
    function cardList() {
      const ps = list();
      const cap = spec.maxitems || 24;
      show(
        ps.length ? null : h('p', { class: 'muted' }, 'No ticket panels yet. Add one to start taking tickets.'),
        ...ps.map((p, i) => h('div', { class: 'tt', style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' },
          h('div', { style: 'flex:1;min-width:200px' }, h('b', {}, p.name || 'Panel'), h('div', { class: 'muted small' }, (KIND_NAME[p.kind] || 'Ticket') + ' · ' + (p.buttons || []).map((b) => b.label).join(', '))),
          h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { wiz = clone(Object.assign(blankPanel(), p, { extras: Object.assign(blankPanel().extras, p.extras || {}), apply: Object.assign(blankPanel().apply, p.apply || {}) })); idx = i; step = 1; tab = 0; err = ''; paint(); } }, 'Edit'),
          h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Delete panel', onclick: async () => { if (await rexDialog.confirm('Delete this panel?', 'Already posted panels stop working. Open tickets stay.', 'Delete', true)) { set(spec.key, list().filter((_, j) => j !== i)); cardList(); } } }, 'Delete'))),
        ps.length < cap ? h('div', {}, h('button', { type: 'button', class: 'btn sm', disabled: dis, onclick: () => { wiz = blankPanel(); idx = -1; step = 0; tab = 0; err = ''; paint(); } }, '+ Add a new ticket panel')) : null,
        ps.length ? h('p', { class: 'muted small' }, 'Save, then post a panel with /ticket-panel.') : null);
    }

    /* ---------- wizard steps ---------- */
    function stepType() {
      return h('div', {}, h('p', { class: 'muted' }, 'What kind of ticket is this panel for?'),
        ...KINDS.map((k) => h('div', { class: 'tt', role: 'button', tabindex: 0, style: 'cursor:pointer;margin:6px 0;border:1px solid ' + (wiz.kind === k[0] ? 'var(--accent,#2f8cff)' : 'transparent'),
          onclick: () => { wiz.kind = k[0]; if (k[0].startsWith('apply')) wiz.buttons.forEach((b) => { b.form = true; if (!b.questions.length) b.questions = [blankQ()]; }); paint(); } },
          h('b', {}, k[1]), h('div', { class: 'muted small' }, k[2]))));
    }
    function stepPanel() {
      const isApply = wiz.kind.startsWith('apply');
      return h('div', {},
        h('div', { class: 'tt-grid' },
          field('Panel name (only you see this)', text(wiz.name, (v) => { wiz.name = v; }, { maxlength: 45, placeholder: 'Support panel' })),
          field('Members pick with', sel([['buttons', 'Buttons'], ['menu', 'A select menu']], wiz.style, (v) => { wiz.style = v; })),
          field(wiz.kind === 'thread' ? 'Channel the panel and threads live in' : 'Channel to post it in (optional)', chanSel(texts, wiz.channel_id, (v) => { wiz.channel_id = v; }, 'Choose when I post it'))),
        h('div', { class: 'tt-grid' },
          field('Embed title', text(wiz.title, (v) => { wiz.title = v; }, { maxlength: 100 })),
          field('Colour (#RRGGBB)', text(wiz.color, (v) => { wiz.color = v; }, { maxlength: 7, placeholder: '#5865F2' })),
          field('Banner image link (optional)', text(wiz.banner, (v) => { wiz.banner = v; }, { maxlength: 300, placeholder: 'https://' }))),
        field('Embed description', area(wiz.description, (v) => { wiz.description = v; }, 3, 1000)),
        wiz.kind === 'channel' ? field('Category tickets open in', chanSel(cats, wiz.category_id, (v) => { wiz.category_id = v; }, 'Rex decides'), 'Each panel has its own category.') : null);
    }
    function stepButtons() {
      const isApply = wiz.kind.startsWith('apply');
      return h('div', {},
        h('h4', {}, wiz.style === 'menu' ? 'Menu options' : 'Buttons'),
        ...wiz.buttons.map((b, i) => h('div', { class: 'tt', style: 'padding:10px' },
          h('div', { class: 'tt-grid' },
            field(isApply ? 'Position / form name' : 'Name', text(b.label, (v) => { b.label = v; }, { maxlength: 45 })),
            field('Emoji', text(b.emoji, (v) => { b.emoji = v; }, { maxlength: 8, placeholder: '🎫' })),
            wiz.style === 'buttons' ? field('Colour', sel(COLORS, b.color, (v) => { b.color = v; })) : null,
            null),
          wiz.buttons.length > 1 ? h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { wiz.buttons.splice(i, 1); tab = 0; paint(); } }, 'Remove') : null)),
        wiz.buttons.length < (wiz.style === 'menu' ? 25 : 5) ? h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { const b = blankBtn(isApply ? 'Apply' : 'New type'); if (isApply) { b.form = true; b.questions = [blankQ()]; } wiz.buttons.push(b); paint(); } }, '+ Add ' + (wiz.style === 'menu' ? 'option' : 'button')) : null);
    }
    function stepWelcome() {
      const tabs = [['Everyone (default)', null]].concat(wiz.buttons.map((b) => [b.label || 'Button', b]));
      if (tab >= tabs.length) tab = 0;
      const t = tabs[tab][1], o = t || wiz, dflt = !t;
      const ph = (k) => (dflt ? '' : wiz[k]);
      const nm = fillName(o.name_tpl || wiz.name_tpl, slug(t ? t.label : 'type'));
      const qs = (t && t.form && !isApplyKind() ? t.questions : []).filter((q) => q.q.trim());
      const warnBox = h('div', { role: 'alert' });
      const welcomeArea = area(o.welcome, (v) => { o.welcome = v; refreshWarn(); }, 4, 1000);
      const refreshWarn = () => {
        const txt = (o.welcome || wiz.welcome || '');
        const all = /\{form\.all\}/.test(txt);
        warnBox.replaceChildren(...qs.map((q, i) => (all || txt.includes('{form.q' + (i + 1) + '}') ? null : h('p', { style: 'color:#ff6b6b;margin:4px 0' }, "You haven't added the reply for q" + (i + 1) + ' yet (' + q.q.slice(0, 40) + ')'))).filter(Boolean));
      };
      const addVar = (v) => { welcomeArea.value = (welcomeArea.value + (welcomeArea.value && !/\s$/.test(welcomeArea.value) ? ' ' : '') + v).slice(0, 1000); o.welcome = welcomeArea.value; refreshWarn(); };
      const chipRow = qs.length ? h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin:6px 0' }, h('span', { class: 'muted small' }, 'Add answers:'),
        h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => addVar('{form.all}') }, 'All answers'),
        ...qs.map((q, i) => h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => addVar('{form.q' + (i + 1) + '}') }, 'q' + (i + 1)))) : null;
      refreshWarn();
      return h('div', {},
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px' }, ...tabs.map((x, i) => h('button', { type: 'button', class: 'btn sm' + (i === tab ? '' : ' ghost'), onclick: () => { tab = i; paint(); } }, x[0]))),
        dflt ? null : h('p', { class: 'muted small' }, 'Leave a box empty to use the default.'),
        field('Welcome message', welcomeArea, 'Variables: ' + VARS),
        warnBox,
        chipRow,
        wiz.kind === 'modmail' || wiz.kind.startsWith('apply') ? null : h('div', {},
          h('div', { class: 'tt-grid' },
            field('Channel name', text(o.name_tpl, (v) => { o.name_tpl = v; paint(); }, { maxlength: 100, placeholder: dflt ? '' : wiz.name_tpl }), 'Spaces turn into "-". Example: ' + (slug(nm) || '...')),
            field('Channel description', text(o.desc_tpl, (v) => { o.desc_tpl = v; }, { maxlength: 300, placeholder: dflt ? '' : wiz.desc_tpl }), 'Variables: ' + VARS)),
          null),
        h('div', { class: 'tt-grid' },
          field('Staff role', roleSel(o.staff_role_id, (v) => { o.staff_role_id = v; }, dflt ? 'The ticket staff role' : 'Default')),
          field('Ping role when it opens', roleSel(o.ping_role_id, (v) => { o.ping_role_id = v; }, 'No ping')),
          dflt ? null : field('Max open per person', num(o.max_open || 1, 1, 5, (v) => { o.max_open = v; }))));
    }
    const isApplyKind = () => wiz.kind.startsWith('apply');
    const qMax = () => (isApplyKind() ? 25 : 5);
    function qEditor(b, onChange) {
      const kinds = isApplyKind() ? APPLY_QKINDS : QKINDS;
      const box = h('div', {});
      const draw = () => {
        const kids = b.questions.map((q, qi) => {
          if (!kinds.some((k) => k[0] === q.kind)) q.kind = 'short';
          const move = (d) => { const j = qi + d; if (j < 0 || j >= b.questions.length) return; [b.questions[qi], b.questions[j]] = [b.questions[j], b.questions[qi]]; draw(); onChange(); };
          return h('div', { class: 'tt', style: 'padding:12px;margin:8px 0' },
            h('div', { style: 'display:flex;align-items:center;gap:8px;margin-bottom:8px' },
              h('b', {}, 'Q' + (qi + 1)), h('code', { class: 'muted small' }, isApplyKind() ? '' : '{form.q' + (qi + 1) + '}'), h('span', { style: 'flex:1' }),
              h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Move up', onclick: () => move(-1) }, '↑'),
              h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Move down', onclick: () => move(1) }, '↓'),
              h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { b.questions.splice(qi, 1); draw(); onChange(); } }, 'Remove')),
            h('input', { type: 'text', style: 'width:100%', maxlength: 300, placeholder: 'Type the question', value: q.q, disabled: dis, oninput: (e) => { q.q = e.target.value; } }),
            h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px' },
              sel(kinds, q.kind, (v) => { q.kind = v; if (OPT_KINDS.includes(v) && (q.options || []).length < 2) q.options = ['', '']; draw(); onChange(); }),
              q.kind === 'yesno' ? null : sel([['1', 'Required'], ['0', 'Optional']], q.required ? '1' : '0', (v) => { q.required = v === '1'; })),
            OPT_KINDS.includes(q.kind) ? field('Options, one per line (2 to ' + (q.kind === 'choice' ? 25 : 10) + ')', area((q.options || []).join('\n'), (v) => { q.options = v.split('\n').slice(0, q.kind === 'choice' ? 25 : 10); }, 3, 1200)) : null);
        });
        box.replaceChildren(...kids, ...(b.questions.length < qMax() ? [h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { b.questions.push(blankQ()); draw(); onChange(); } }, '+ Add a question')] : [h('p', { class: 'muted small' }, 'Discord forms hold up to ' + qMax() + ' questions.')]));
      };
      draw();
      return box;
    }
    function stepQuestions() {
      const need = wiz.buttons;
      if (!need.length) return h('p', { class: 'muted' }, 'Add a button in step 3 first.');
      if (tab >= need.length) tab = 0;
      const b = need[tab];
      const a = wiz.apply;
      return h('div', {},
        need.length > 1 ? h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px' }, ...need.map((x, i) => h('button', { type: 'button', class: 'btn sm' + (i === tab ? '' : ' ghost'), onclick: () => { tab = i; paint(); } }, x.label || 'Button'))) : null,
        isApplyKind() ? field('What are people applying for?', text(b.what, (v) => { b.what = v; }, { maxlength: 100, placeholder: 'Moderator' })) : null,
        isApplyKind() ? null : toggle('Ask a form before opening "' + (b.label || 'this ticket') + '"', b.form, (v) => {
          b.form = v;
          if (v && !b.questions.length) b.questions = [blankQ()];
          if (v && !/\{form\./.test(b.welcome || wiz.welcome || '')) b.welcome = ((b.welcome || wiz.welcome || '') + '\n\n{form.all}').slice(0, 1000);
          paint();
        }, 'Members answer in a pop-up. Staff see the answers wherever you put {form.all} or {form.q1} in the welcome message (step 4).'),
        (isApplyKind() || b.form) ? qEditor(b, () => {}) : h('p', { class: 'muted' }, 'No form for this button. Members open the ticket straight away.'),
        isApplyKind() ? h('div', {},
          h('div', { class: 'tt-grid' },
            field('Applications per person', num(a.max_per_person, 1, 10, (v) => { a.max_per_person = v; })),
            field('Hours between applications', num(a.cooldown_hours, 0, 720, (v) => { a.cooldown_hours = v; })),
            field('Role given when accepted', roleSel(a.accept_role, (v) => { a.accept_role = v; }, 'None'))),
          field('Message sent when accepted', area(a.accept_message, (v) => { a.accept_message = v; }, 3, 1000)),
          field('Message sent when denied', area(a.deny_message, (v) => { a.deny_message = v; }, 3, 1000))) : null);
    }
    function stepExtras() {
      const x = wiz.extras;
      if (isApplyKind()) return h('p', { class: 'muted' }, 'Applications arrive in the application review channel set at the top of this tab, with Reply / Accept / Deny buttons. Nothing else to set here.');
      return h('div', {},
        toggle('DM the ticket owner when it closes', x.dm_owner, (v) => { x.dm_owner = v; }),
        toggle('Ask for a rating when it closes', x.rating, (v) => { x.rating = v; }),
        toggle('Ask staff for a close reason (shown to the member)', x.close_reason, (v) => { x.close_reason = v; }),
        toggle('Send a transcript when it closes', x.transcript, (v) => { x.transcript = v; }, 'Sent to the server log channel (Logs & Reports tab) and to the ticket owner if DMs are on.'),
        h('div', { class: 'tt-grid' },
          field('Close after no messages for (hours, 0 = never)', num(x.autoclose_hours, 0, 720, (v) => { x.autoclose_hours = v; })),
          field('Warn this many hours before (0 = no warning)', num(x.warn_hours, 0, 720, (v) => { x.warn_hours = v; }))),
        wiz.kind === 'modmail' ? null : toggle('Show a "Reopen" button on closed tickets', x.reopen, (v) => { x.reopen = v; }));
    }

    function paint() {
      if (!wiz) return cardList();
      const body = [stepType, stepPanel, stepButtons, stepWelcome, stepQuestions, stepExtras][step]();
      const last = step === STEPS.length - 1;
      show(
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px' }, ...STEPS.map((s, i) => h('span', { class: 'tag', style: 'padding:4px 10px;border-radius:99px;' + (i === step ? 'background:var(--accent,#2f8cff);color:#fff' : 'opacity:.7') }, (i + 1) + ' ' + s))),
        body,
        err ? h('p', { style: 'color:#ff6b6b', role: 'alert' }, err) : null,
        h('div', { style: 'display:flex;gap:8px;margin-top:14px;flex-wrap:wrap' },
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { if (step === 0) { wiz = null; err = ''; cardList(); } else { step--; tab = 0; err = ''; paint(); } } }, step === 0 ? 'Cancel' : 'Back'),
          h('button', { type: 'button', class: 'btn sm', disabled: dis, onclick: () => {
            if (step === 2 || last) { err = validate(); if (err) { paint(); return; } }
            if (!last) { step++; tab = 0; err = ''; paint(); return; }
            commit(); wiz = null; cardList();
          } }, last ? (idx >= 0 ? 'Save panel' : 'Add panel') : 'Next')));
    }
    cardList();
    return root;
  }

  window.rexTicketPanels = { control, KIND_NAME, fillName };
})();
