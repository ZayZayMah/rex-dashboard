'use strict';
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('dashboard');
  if (REX.blocked) return;
  const gid = new URLSearchParams(location.search).get('id');

  const fail = (title, text, withLogin) => app.replaceChildren(stateScreen(title, text,
    withLogin ? h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord') : h('a', { class: 'btn ghost', href: '/dashboard' }, 'Back to servers')));
  if (!me) return fail('Log in first', 'Log in with Discord to manage this server.', true);
  if (!gid) return fail('No server selected', 'Pick a server from your list.');

  let data;
  try { data = await api('/api/guilds/' + encodeURIComponent(gid)); } catch (e) {
    if (e.status === 404) return fail('Rex is not in this server', 'Add Rex to the server and give it a minute to report in, then come back.');
    if (e.status === 403) return fail('No access', 'You need the Manage Server permission in that server.');
    return fail('Could not load this server', e.message);
  }
  const guild = data.guild, schema = data.schema;
  if (!schema || !schema.sections || !schema.sections.length) return fail('Settings are not available yet', 'Rex has not sent its settings list to the website. Make sure the bot is online and the dashboard connector is installed.');
  document.title = guild.name + ' - Rex';

  let original = Object.assign({}, data.values), draft = Object.assign({}, data.values);
  let pending = data.pending || [], results = data.results || [], errors = {};
  let botOnline = data.bot_online, ownerInfo = data.owner_info || null;
  const canAdmin = data.can_admin, ownerOverride = data.owner_override, canUndo = !!data.can_undo;
  const ownerMode = !!me.owner_mode;
  const labelOf = {}, specOf = {};
  schema.sections.forEach((s) => s.settings.forEach((x) => { labelOf[x.key] = x.label; specOf[x.key] = x; }));
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const dirtyKeys = () => Object.keys(draft).filter((k) => !eq(draft[k], original[k]));
  const tierOn = (t) => t === 'free' || ownerOverride || (guild.tiers[t] && guild.tiers[t].active);
  const secs = () => schema.sections.filter((x) => tierOn(x.tier) && (!x.only_recent || guild.recent));   // sections the plan doesn't include are hidden, not greyed out
  const lockReason = (spec) => (!tierOn(spec.tier) ? 'tier' : (spec.perm === 'admin' && !canAdmin ? 'perm' : null));
  const chanById = Object.fromEntries(guild.channels.map((c) => [c.id, c]));
  const roleById = Object.fromEntries(guild.roles.map((r) => [r.id, r]));
  let hideLog = ownerMode && sessionStorage.getItem('rex-hide-log') !== '0';

  /* ---------------------------------------------------------------- value display (used by the activity log) */
  function fmtVal(key, v) {
    const spec = specOf[key];
    if (v === undefined) return '(not set)';
    if (v === null || v === '' || (Array.isArray(v) && !v.length)) return '(empty)';
    if (!spec) return String(v).slice(0, 120);
    switch (spec.type) {
      case 'toggle': return v ? 'On' : 'Off';
      case 'channel': return chanById[String(v)] ? '#' + chanById[String(v)].name : 'unknown channel';
      case 'role': return roleById[String(v)] ? '@' + roleById[String(v)].name : 'unknown role';
      case 'select': { const o = (spec.options || []).find((x) => String(x.value) === String(v)); return o ? o.label : String(v); }
      case 'tags': return v.join(', ').slice(0, 160);
      case 'roles': return v.map((id) => (roleById[String(id)] ? '@' + roleById[String(id)].name : 'unknown role')).join(', ').slice(0, 160);
      case 'tickettypes': return v.map((t) => t.label).join(', ');
      case 'ticketpanels': return (v || []).length + ' extra panel(s)';
      case 'tpanels': return (v || []).length + ' ticket panel(s)';
      case 'appealcfg': return v && v.enabled === false ? 'Off' : 'On';
      case 'applyforms': return (v || []).length + ' form(s)';
      case 'channels': return (v || []).length + ' channel(s)';
      case 'levelroles': return (v || []).length + ' reward(s)';
      case 'creators': return (v || []).length + ' creator(s)';
      case 'card': return v && v.layers && v.layers.length ? 'Image card on' : 'Off';
      case 'airules': return (v || []).length + ' rule(s)';
      case 'text': case 'url': { const s = String(v); return '"' + (s.length > 120 ? s.slice(0, 117) + '...' : s) + '"'; }
      default: return String(v);
    }
  }

  /* ---------------------------------------------------------------- controls */
  const set = (key, value) => { draft[key] = value; delete errors[key]; refreshBar(); const e = document.getElementById('err-' + CSS.escape(key)); if (e) e.textContent = ''; };

  function rocker(key, locked) {
    const b = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-checked': String(!!draft[key]), disabled: locked ? true : null });
    b.addEventListener('click', () => { const on = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(on)); set(key, on); const card = b.closest('.switch-card'); if (card) card.classList.toggle('on', on); });
    return b;
  }
  function segmented(spec, locked) {
    const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': spec.label });
    const paint = () => wrap.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', String(String(spec.options[i].value) === String(draft[spec.key]))));
    spec.options.forEach((o) => wrap.append(h('button', { type: 'button', role: 'radio', disabled: locked ? true : null, onclick: () => { set(spec.key, o.value); paint(); } }, o.label)));
    paint();
    return wrap;
  }
  function stepper(spec, locked) {
    const input = h('input', { type: 'number', inputmode: 'numeric', min: spec.min, max: spec.max, step: 1, id: 'f-' + spec.key, disabled: locked ? true : null });
    input.value = draft[spec.key] == null ? '' : draft[spec.key];
    const clamp = (n) => Math.max(spec.min != null ? spec.min : -1e9, Math.min(spec.max != null ? spec.max : 1e9, n));
    const bump = (d) => { const n = clamp((parseInt(input.value, 10) || 0) + d); input.value = n; set(spec.key, n); };
    input.addEventListener('input', () => { const n = parseInt(input.value, 10); set(spec.key, Number.isNaN(n) ? original[spec.key] : n); });
    return h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': 'Decrease', disabled: locked ? true : null, onclick: () => bump(-1) }, '-'), input,
      h('button', { type: 'button', 'aria-label': 'Increase', disabled: locked ? true : null, onclick: () => bump(1) }, '+'));
  }
  function combo(spec, items, locked, noneLabel) {
    const wrap = h('div', { class: 'combo' });
    const btn = h('button', { type: 'button', class: 'combo-btn', id: 'f-' + spec.key, disabled: locked ? true : null, 'aria-haspopup': 'listbox' });
    let list = null;
    const cur = () => items.find((i) => i.id === String(draft[spec.key] || ''));
    const warn = h('div', { class: 'no-access', role: 'alert', hidden: true });
    function paintBtn() {
      const c = cur(), v = String(draft[spec.key] || '');
      warn.hidden = !(c && c.usable === false);
      warn.textContent = 'Rex can\'t use this ' + (c && c.dot !== undefined ? 'role (move Rex\'s role above it and give it Manage Roles)' : 'channel (give Rex View Channel, Send Messages and Embed Links there)') + '. This setting won\'t work until that is fixed.';
      btn.replaceChildren(
        c ? [c.dot !== undefined ? h('span', { class: 'dot', style: c.dot ? 'background:#' + c.dot : '' }) : h('span', { class: 'glyph' }, c.glyph || '#'), h('span', {}, c.label)]
          : v ? h('span', { class: 'muted' }, 'Unknown (' + v + ')') : h('span', { class: 'ph' }, noneLabel),
        h('span', { class: 'caret' }, 'v'));
    }
    function close() { if (list) { list.remove(); list = null; document.removeEventListener('mousedown', outside); } }
    function outside(e) { if (list && !wrap.contains(e.target)) close(); }
    function pick(id) { set(spec.key, id); paintBtn(); close(); }
    btn.addEventListener('click', () => {
      if (list) return close();
      const q = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search' });
      const opts = h('div', { class: 'combo-opts', role: 'listbox' });
      const draw = () => {
        const f = q.value.trim().toLowerCase();
        const rows = [h('button', { type: 'button', onclick: () => pick('') }, h('span', { class: 'muted' }, noneLabel))];
        items.filter((i) => !f || i.label.toLowerCase().includes(f)).slice(0, 120).forEach((i) => rows.push(h('button', { type: 'button', class: (String(draft[spec.key]) === i.id ? 'sel' : '') + (i.usable === false ? ' off' : ''), disabled: i.usable === false ? true : null, title: i.usable === false ? 'Rex has no access to this' : null, onclick: () => pick(i.id) },
          i.dot !== undefined ? h('span', { class: 'dot', style: i.dot ? 'background:#' + i.dot : '' }) : h('span', { class: 'glyph' }, i.glyph || '#'), i.label, i.parent ? h('span', { class: 'par' }, i.parent) : null, i.usable === false ? h('span', { class: 'par' }, 'no access') : null)));
        opts.replaceChildren(...rows);
      };
      q.addEventListener('input', draw); draw();
      list = h('div', { class: 'combo-list' }, q, opts);
      wrap.append(list); q.focus();
      setTimeout(() => document.addEventListener('mousedown', outside), 0);
    });
    paintBtn();
    wrap.append(btn, warn);
    return wrap;
  }
  function tagControl(spec, locked) {
    const list = Array.isArray(draft[spec.key]) ? draft[spec.key].slice() : [];
    const input = h('input', { type: 'text', id: 'f-' + spec.key, placeholder: 'Type and press Enter', disabled: locked ? true : null, maxlength: spec.maxlen || 100 });
    const chipsEl = h('div', { class: 'chips' });
    const paint = () => chipsEl.replaceChildren(...list.map((t, i) => h('button', { type: 'button', class: 'chip', title: 'Remove', disabled: locked ? true : null, onclick: () => { list.splice(i, 1); set(spec.key, list.slice()); paint(); } }, t, h('span', { class: 'n' }, 'x'))));
    const add = () => { const v = spec.keepcase ? input.value.trim() : input.value.trim().toLowerCase(); if (v && !list.includes(v) && list.length < (spec.maxitems || 50)) { list.push(v); set(spec.key, list.slice()); paint(); } input.value = ''; };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } });
    input.addEventListener('blur', add);
    paint();
    return h('div', { class: 'tagbox' }, input, chipsEl);
  }
  function rolesControl(spec, locked) {
    const chosen = () => (Array.isArray(draft[spec.key]) ? draft[spec.key] : []);
    const chips = h('div', { class: 'chips' });
    const search = h('input', { type: 'search', placeholder: 'Search roles to add', 'aria-label': 'Search roles', disabled: locked ? true : null });
    const opts = h('div', { class: 'combo-opts', style: 'max-height:200px;overflow:auto;display:none' });
    const paint = () => {
      chips.replaceChildren(...chosen().map((id) => { const r = roleById[id]; return h('button', { type: 'button', class: 'chip', title: 'Remove', disabled: locked ? true : null,
        onclick: () => { set(spec.key, chosen().filter((x) => x !== id)); paint(); drawOpts(); } },
        h('span', { class: 'dot', style: r && r.color ? 'background:#' + r.color.toString(16).padStart(6, '0') : '' }), r ? r.name : 'Unknown', h('span', { class: 'n' }, 'x')); }));
      if (!chosen().length) chips.append(h('span', { class: 'muted small' }, 'No roles chosen'));
    };
    const drawOpts = () => {
      const f = search.value.trim().toLowerCase();
      const rows = guild.roles.filter((r) => !r.managed && !chosen().includes(r.id) && (!f || r.name.toLowerCase().includes(f))).slice(0, 80);
      opts.style.display = f || document.activeElement === search ? 'block' : 'none';
      opts.replaceChildren(...rows.map((r) => h('button', { type: 'button', onclick: () => { if (chosen().length >= (spec.maxitems || 20)) return; set(spec.key, chosen().concat([r.id])); search.value = ''; paint(); drawOpts(); } },
        h('span', { class: 'dot', style: r.color ? 'background:#' + r.color.toString(16).padStart(6, '0') : '' }), r.name)));
    };
    search.addEventListener('input', drawOpts); search.addEventListener('focus', drawOpts);
    search.addEventListener('blur', () => setTimeout(() => { opts.style.display = 'none'; }, 180));
    paint();
    return h('div', { class: 'tagbox' }, chips, search, opts);
  }
  const fileToImage = (file, maxW, maxH) => new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG, WebP or GIF image.'));
    const rd = new FileReader();
    rd.onerror = () => reject(new Error('Could not read that file.'));
    rd.onload = () => {
      if (file.type === 'image/gif' && file.size < 400 * 1024) return resolve(rd.result);
      const img = new Image();
      img.onerror = () => reject(new Error('That image could not be opened.'));
      img.onload = () => {
        const k = Math.min(1, maxW / img.width, maxH / img.height);
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let out = c.toDataURL('image/webp', 0.9);
        if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.88);
        let q = 0.8;
        while (out.length * 0.75 > 400 * 1024 && q > 0.3) { out = c.toDataURL('image/jpeg', q); q -= 0.15; }
        if (out.length * 0.75 > 400 * 1024) return reject(new Error('That image is too big even after shrinking.'));
        resolve(out);
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  });
  function uploadButton(spec, el, locked) {
    const dims = /banner/.test(spec.key) ? [1100, 440] : /avatar/.test(spec.key) ? [512, 512] : [1024, 1024];
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', style: 'display:none' });
    const status = h('span', { class: 'muted small' });
    const thumb = h('img', { alt: '', style: 'height:40px;max-width:80px;border-radius:8px;object-fit:cover;display:none' });
    const paintThumb = () => { const v = el.value; if (/^https?:/.test(v)) { thumb.src = v; thumb.style.display = ''; } else thumb.style.display = 'none'; };
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0]; if (!f) return;
      status.textContent = 'Uploading...';
      try {
        const dataUrl = window.rexCrop ? await window.rexCrop.open(f, dims[0], dims[1]) : await fileToImage(f, dims[0], dims[1]);
        if (!dataUrl) { status.textContent = ''; input.value = ''; return; }
        const r = await api('/api/upload', { method: 'POST', body: { data: dataUrl } });
        el.value = r.url; set(spec.key, r.url); paintThumb(); status.textContent = 'Uploaded. Save to apply.';
      } catch (e) { status.textContent = ''; toast(e.message, 'bad'); }
      input.value = '';
    });
    el.addEventListener('input', paintThumb); paintThumb();
    return h('div', { style: 'display:flex;gap:10px;align-items:center;margin-top:8px;flex-wrap:wrap' },
      h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => input.click() }, icon('plus', 14), ' Upload a file'), thumb, status, input);
  }
  function typesEditor(rows, onchange, o) {
    // o: { max, locked, single } - single = Free plan panel: one button that opens a ticket straight away
    const box = h('div', { class: 'tt-list' });
    const cats = guild.channels.filter((c) => c.type === 'category');
    const roles = guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position);
    const dis = o.locked ? true : null;
    const blank = () => ({ id: '', label: '', emoji: '', action: o.single ? 'channel' : 'form', url: '', category_id: '', staff_role_id: '', welcome: '', max_open: 1, questions: [''], apply: null, form_id: '' });
    rows.splice(0, rows.length, ...rows.map((t) => Object.assign(blank(), t, { questions: (t.questions || []).slice(0, 5) })));
    const newApply = () => ({ what: '', max_per_person: 1, cooldown_hours: 24, questions: [{ q: '', kind: 'short', required: true, options: [] }] });
    const push = () => onchange(rows.filter((r) => r.label.trim()).map((r) => {
      const out = { id: r.id || '', label: r.label.trim(), emoji: r.emoji.trim(), action: r.action, url: r.url.trim(), category_id: r.category_id || '', staff_role_id: r.staff_role_id || '', welcome: r.welcome.trim(), max_open: r.max_open || 1, questions: r.questions.map((q) => q.trim()).filter(Boolean) };
      if (r.action === 'apply_dm' || r.action === 'apply_web') { const a = r.apply || newApply(); out.apply = { what: (a.what || '').trim(), max_per_person: a.max_per_person, cooldown_hours: a.cooldown_hours, questions: a.questions.filter((q) => q.q.trim()).map((q) => ({ q: q.q.trim(), kind: q.kind, required: !!q.required, options: q.kind === 'choice' ? q.options.map((x) => x.trim()).filter(Boolean) : [] })) }; }
      if (r.action === 'apply') out.form_id = r.form_id || '';
      return out;
    }));
    const field = (label, el) => h('label', { class: 'tt-f' }, h('span', {}, label), el);
    const sel = (opts, val, on) => { const e = h('select', { disabled: dis }, opts.map((x) => h('option', { value: x[0] }, x[1]))); e.value = String(val == null ? '' : val); e.addEventListener('change', () => on(e.value)); return e; };
    const num = (val, min, max, on) => h('input', { type: 'number', min, max, value: val, disabled: dis, oninput: (e) => { const n = parseInt(e.target.value, 10); on(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min); } });
    const ACTIONS = [['form', 'Form, then ticket'], ['channel', 'Ticket straight away'], ['dm', 'Ticket in DMs'], ['link', 'Open a link'], ['apply', 'Application form'], ['giveaway', 'Giveaway prize claim']].concat(rows.some((x) => x.action === 'apply_dm') ? [['apply_dm', 'Old: application (in DMs)']] : [], rows.some((x) => x.action === 'apply_web') ? [['apply_web', 'Old: application (website)']] : []);
    const forms = () => (Array.isArray(original.application_forms) ? original.application_forms : []).filter((f) => f && f.id);
    function applyBox(r, paint) {
      if (!r.apply) r.apply = newApply();
      const a = r.apply;
      return h('div', { class: 'tt-q', style: 'border-top:1px solid var(--line,#ffffff22);padding-top:10px' },
        h('div', { class: 'tt-grid' },
          field('What are people applying for?', h('input', { type: 'text', maxlength: 100, value: a.what, disabled: dis, placeholder: 'e.g. Moderator', oninput: (e) => { a.what = e.target.value; push(); } })),
          field('Applications per person (0 = no limit)', num(a.max_per_person, 0, 20, (n) => { a.max_per_person = n; push(); })),
          field('Hours between applications', num(a.cooldown_hours, 0, 720, (n) => { a.cooldown_hours = n; push(); }))),
        h('span', { class: 'muted small' }, 'Questions (up to 25). ' + (r.action === 'apply_dm' ? 'Rex asks them one by one in DMs.' : 'People fill them in on one page after signing in.') + ' Results go to your mod log channel.'),
        ...a.questions.map((q, qi) => h('div', { class: 'tt', style: 'padding:10px' },
          h('div', { style: 'display:flex;gap:6px;align-items:center' },
            h('input', { type: 'text', maxlength: 300, value: q.q, disabled: dis, placeholder: 'Question ' + (qi + 1), oninput: (e) => { q.q = e.target.value; push(); } }),
            h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Remove question', onclick: () => { a.questions.splice(qi, 1); paint(); push(); } }, icon('trash', 14))),
          h('div', { class: 'tt-grid', style: 'margin-top:8px' },
            field('Answer type', sel([['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Multiple choice']], q.kind, (v) => { q.kind = v; if (v === 'choice' && !q.options.length) q.options = ['', '']; paint(); push(); })),
            field('Required?', sel([['1', 'Required'], ['0', 'Optional']], q.required ? '1' : '0', (v) => { q.required = v === '1'; push(); }))),
          q.kind === 'choice' ? field('Options (one per line, up to 10)', h('textarea', { rows: 3, disabled: dis, oninput: (e) => { q.options = e.target.value.split('\n').slice(0, 10); push(); } }, q.options.join('\n'))) : null)),
        a.questions.length < 25 ? h('div', {}, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { a.questions.push({ q: '', kind: 'short', required: true, options: [] }); paint(); } }, icon('plus', 14), ' Add a question')) : null);
    }
    function paint() {
      box.replaceChildren(...rows.map((r, i) => {
        const isApply = r.action === 'apply_dm' || r.action === 'apply_web';
        const isForm = r.action === 'apply';
        return h('div', { class: 'tt' },
          h('div', { class: 'tt-top' },
            h('b', {}, 'Button ' + (i + 1)),
            h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Remove button', onclick: () => { rows.splice(i, 1); paint(); push(); } }, icon('trash', 16))),
          h('div', { class: 'tt-grid' },
            field('Button name', h('input', { type: 'text', maxlength: 45, value: r.label, disabled: dis, placeholder: 'e.g. Report a player', oninput: (e) => { r.label = e.target.value; push(); } })),
            field('Emoji (optional)', h('input', { type: 'text', maxlength: 8, value: r.emoji, disabled: dis, placeholder: '🎫', oninput: (e) => { r.emoji = e.target.value; push(); } })),
            o.single ? null : field('What the button does', sel(ACTIONS, r.action, (v) => { r.action = v; if ((v === 'apply_dm' || v === 'apply_web') && !r.apply) r.apply = newApply(); paint(); push(); })),
            isForm ? field('Which application?', sel([['', forms().length ? 'Choose a form' : 'No forms yet - build one on the Applications page']].concat(forms().map((f) => [f.id, f.name + ' (' + (f.mode === 'web' ? 'website' : 'DMs') + ')'])), r.form_id || '', (v) => { r.form_id = v; push(); })) : null,
            r.action === 'link' ? field('Link', h('input', { type: 'url', maxlength: 300, value: r.url, disabled: dis, placeholder: 'https://', oninput: (e) => { r.url = e.target.value; push(); } })) : null,
            (r.action !== 'link' && r.action !== 'giveaway' && !isApply && !isForm) ? field('Category for the ticket', sel([['', 'Use the default category']].concat(cats.map((c) => [c.id, c.name])), r.category_id, (v) => { r.category_id = v; push(); })) : null,
            (r.action !== 'link' && r.action !== 'giveaway' && !isApply && !isForm) ? field('Staff role', sel([['', 'Use the default staff role']].concat(roles.map((x) => [x.id, x.name])), r.staff_role_id, (v) => { r.staff_role_id = v; push(); })) : null,
            (r.action !== 'link' && r.action !== 'giveaway' && !isApply && !isForm) ? field('Tickets per person', sel([['1', '1'], ['2', '2'], ['3', '3'], ['5', '5']], r.max_open, (v) => { r.max_open = parseInt(v, 10); push(); })) : null),
          (r.action !== 'link' && r.action !== 'giveaway' && !isApply && !isForm) ? field('Welcome message (optional, use {user} and {server})', h('textarea', { maxlength: 500, disabled: dis, rows: 2, oninput: (e) => { r.welcome = e.target.value; push(); } }, r.welcome)) : null,
          r.action === 'giveaway' ? h('p', { class: 'muted small' }, 'When someone presses this, Rex looks for a giveaway they won, then opens a prize ticket with the giveaway shown in it. Uses your default ticket category and staff roles.') : null,
          isApply ? applyBox(r, paint) : null,
          (r.action === 'form' || r.action === 'dm') ? h('div', { class: 'tt-q' }, h('span', { class: 'muted small' }, 'Questions (up to 5)'),
            ...r.questions.map((q, qi) => h('div', { style: 'display:flex;gap:6px' },
              h('input', { type: 'text', maxlength: 45, value: q, disabled: dis, placeholder: 'Question ' + (qi + 1), oninput: (e) => { r.questions[qi] = e.target.value; push(); } }),
              h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { r.questions.splice(qi, 1); paint(); push(); } }, icon('trash', 14)))),
            r.questions.length < 5 ? h('div', {}, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { r.questions.push(''); paint(); } }, icon('plus', 14), ' Add a question')) : null) : null);
      }),
      rows.length < o.max ? h('div', {}, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { rows.push(blank()); paint(); } }, icon('plus', 14), o.single ? ' Add the button' : ' Add a ticket button')) : null);
    }
    paint();
    return box;
  }
  function applyForms(spec, locked) {
    const dis = locked ? true : null;
    const roles = guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position);
    const box = h('div', { class: 'tt-list' });
    const blankQ = () => ({ q: '', kind: 'short', required: true, options: [], min_len: 0 });
    const forms = (Array.isArray(draft[spec.key]) ? draft[spec.key] : []).map((f) => Object.assign({ id: '', name: '', what: '', mode: 'dm', accept_role: '', accept_message: '', deny_message: '', max_per_person: 1, cooldown_hours: 24 }, f, { questions: (f.questions || []).map((q) => Object.assign(blankQ(), q, { options: (q.options || []).slice() })) }));
    const push = () => set(spec.key, forms.filter((f) => f.name.trim() || f.what.trim()).map((f) => ({ id: f.id, name: (f.name || f.what).trim(), what: (f.what || f.name).trim(), mode: f.mode, accept_role: f.accept_role || '', accept_message: f.accept_message.trim(), deny_message: f.deny_message.trim(), max_per_person: f.max_per_person, cooldown_hours: f.cooldown_hours,
      questions: f.questions.filter((q) => q.q.trim()).map((q) => ({ q: q.q.trim(), kind: q.kind, required: !!q.required, min_len: q.kind === 'choice' ? 0 : (q.min_len || 0), options: q.kind === 'choice' ? q.options.map((x) => x.trim()).filter(Boolean) : [] })) })));
    const field = (label, el) => h('label', { class: 'tt-f' }, h('span', {}, label), el);
    const sel = (opts, val, on) => { const e = h('select', { disabled: dis }, opts.map((x) => h('option', { value: x[0] }, x[1]))); e.value = String(val == null ? '' : val); e.addEventListener('change', () => on(e.value)); return e; };
    const num = (val, min, max, on) => h('input', { type: 'number', min, max, value: val, disabled: dis, oninput: (e) => { const n = parseInt(e.target.value, 10); on(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min); } });
    function paint() {
      box.replaceChildren(
        ...forms.map((f, i) => h('div', { class: 'tt' },
          h('div', { class: 'tt-top' }, h('b', {}, 'Form ' + (i + 1) + (f.name ? ': ' + f.name : '')),
            h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Remove form', onclick: () => { forms.splice(i, 1); paint(); push(); } }, icon('trash', 16))),
          h('div', { class: 'tt-grid' },
            field('Form name (only you see this)', h('input', { type: 'text', maxlength: 45, value: f.name, disabled: dis, placeholder: 'e.g. Moderator application', oninput: (e) => { f.name = e.target.value; push(); } })),
            field('What are people applying for?', h('input', { type: 'text', maxlength: 100, value: f.what, disabled: dis, placeholder: 'e.g. Moderator', oninput: (e) => { f.what = e.target.value; push(); } })),
            field('Where do they fill it in?', sel([['dm', 'In DMs (Rex asks one by one)'], ['web', 'On the website (one page)']], f.mode, (v) => { f.mode = v; push(); })),
            field('Applications per person (0 = no limit)', num(f.max_per_person, 0, 20, (n) => { f.max_per_person = n; push(); })),
            field('Hours between applications', num(f.cooldown_hours, 0, 720, (n) => { f.cooldown_hours = n; push(); })),
            field('Role given when accepted', sel([['', 'None']].concat(roles.map((x) => [x.id, x.name])), f.accept_role, (v) => { f.accept_role = v; push(); }))),
          field('Message sent when accepted (use {user}, {server}, {role})', h('textarea', { rows: 2, maxlength: 1000, disabled: dis, placeholder: 'Leave empty for the default message', oninput: (e) => { f.accept_message = e.target.value; push(); } }, f.accept_message)),
          field('Message sent when denied', h('textarea', { rows: 2, maxlength: 1000, disabled: dis, placeholder: 'Leave empty for the default message', oninput: (e) => { f.deny_message = e.target.value; push(); } }, f.deny_message)),
          h('span', { class: 'muted small' }, 'Questions (up to 25). Applications arrive in your Mod log channel with Reply / Accept / Deny buttons.'),
          ...f.questions.map((q, qi) => h('div', { class: 'tt', style: 'padding:10px' },
            h('div', { style: 'display:flex;gap:6px;align-items:center' },
              h('input', { type: 'text', maxlength: 300, value: q.q, disabled: dis, placeholder: 'Question ' + (qi + 1), oninput: (e) => { q.q = e.target.value; push(); } }),
              h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Remove question', onclick: () => { f.questions.splice(qi, 1); paint(); push(); } }, icon('trash', 14))),
            h('div', { class: 'tt-grid', style: 'margin-top:8px' },
              field('Answer type', sel([['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Multiple choice']], q.kind, (v) => { q.kind = v; if (v === 'choice' && q.options.length < 2) q.options = ['', '']; paint(); push(); })),
              field('Required?', sel([['1', 'Required'], ['0', 'Optional']], q.required ? '1' : '0', (v) => { q.required = v === '1'; push(); })),
              q.kind !== 'choice' ? field('Minimum characters (0 = none)', num(q.min_len || 0, 0, 1000, (n) => { q.min_len = n; push(); })) : null),
            q.kind === 'choice' ? field('Options (one per line, up to 10)', h('textarea', { rows: 3, disabled: dis, oninput: (e) => { q.options = e.target.value.split('\n').slice(0, 10); push(); } }, q.options.join('\n'))) : null)),
          f.questions.length < 25 ? h('div', {}, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { f.questions.push(blankQ()); paint(); } }, icon('plus', 14), ' Add a question')) : null,
          f.id ? h('p', { class: 'muted small' }, 'Save, then add this form to a ticket panel (Tickets page, "What the button does: Application form"). Website link: /apply/' + guild.id + '/' + f.id) : h('p', { class: 'muted small' }, 'Save first, then add it to a ticket panel.'))),
        forms.length < (spec.maxitems || 25) ? h('div', {}, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { forms.push({ id: '', name: '', what: '', mode: 'dm', accept_role: '', accept_message: '', deny_message: '', max_per_person: 1, cooldown_hours: 24, questions: [blankQ()] }); paint(); } }, icon('plus', 14), ' Add an application form')) : null);
    }
    paint();
    return box;
  }
  function ticketTypes(spec, locked) {
    const rows = (Array.isArray(draft[spec.key]) ? draft[spec.key] : []).slice();
    return typesEditor(rows, (v) => set(spec.key, v), { max: spec.maxitems || 5, locked });
  }
  function ticketPanels(spec, locked) {
    const premium = tierOn('premium') || tierOn('ultra') || tierOn('priority');
    const ultra = tierOn('ultra') || tierOn('priority');
    const cap = ultra ? 24 : premium ? 4 : 1;
    const box = h('div', { class: 'tt-list' });
    let panels = (Array.isArray(draft[spec.key]) ? draft[spec.key] : []).map((p) => Object.assign({ id: '', name: '', title: '', description: '', color: '', types: [] }, p, { types: (p.types || []).slice() }));
    const dis = locked ? true : null;
    const push = () => set(spec.key, panels.map((p) => ({ id: p.id, name: p.name.trim() || 'Panel', title: p.title.trim(), description: p.description.trim(), color: p.color.trim(), types: p.types })));
    const field = (label, el) => h('label', { class: 'tt-f' }, h('span', {}, label), el);
    function paint() {
      box.replaceChildren(h('p', { class: 'muted small' }, ultra ? 'Ultra: unlimited panels, up to 5 buttons each.' : premium ? 'Premium: up to 4 extra panels (5 in total with the main one), up to 5 buttons each.' : 'Free: 1 extra panel (2 in total with the main one), with a single button each. Premium unlocks 5 panels with several buttons, Ultra unlimited.'),
        ...panels.map((p, i) => {
          const inner = typesEditor(p.types, (v) => { p.types = v; push(); }, { max: premium ? 5 : 1, locked, single: !premium });
          return h('div', { class: 'tt' },
            h('div', { class: 'tt-top' }, h('b', {}, 'Panel ' + (i + 2) + (p.name ? ': ' + p.name : '')),
              h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, 'aria-label': 'Remove panel', onclick: () => { panels.splice(i, 1); paint(); push(); } }, icon('trash', 16))),
            h('div', { class: 'tt-grid' },
              field('Panel name (only you see this)', h('input', { type: 'text', maxlength: 45, value: p.name, disabled: dis, oninput: (e) => { p.name = e.target.value; push(); } })),
              field('Embed title', h('input', { type: 'text', maxlength: 100, value: p.title, disabled: dis, placeholder: 'Support Tickets', oninput: (e) => { p.title = e.target.value; push(); } })),
              premium ? field('Colour (#RRGGBB)', h('input', { type: 'text', maxlength: 7, value: p.color, disabled: dis, placeholder: '#5865F2', oninput: (e) => { p.color = e.target.value; push(); } })) : null),
            field('Embed description', h('textarea', { rows: 2, maxlength: 1000, disabled: dis, oninput: (e) => { p.description = e.target.value; push(); } }, p.description)),
            inner,
            p.id ? h('p', { class: 'muted small' }, 'Save, then use "Post a panel" below to send this one to a channel.') : h('p', { class: 'muted small' }, 'Save first, then you can post it.'));
        }),
        panels.length < cap ? h('div', {}, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { panels.push({ id: '', name: '', title: '', description: '', color: '', types: [{ label: 'Open ticket', emoji: '🎫', action: 'channel' }] }); paint(); push(); } }, icon('plus', 14), ' Add a panel')) : h('p', { class: 'muted small' }, 'You are at the panel limit for your plan.'));
    }
    paint();
    return box;
  }
  function textControl(spec, locked) {
    const isColor = /embed_color$/.test(spec.key);
    const el = spec.multiline
      ? h('textarea', { id: 'f-' + spec.key, maxlength: spec.maxlen || 200, disabled: locked ? true : null })
      : h('input', { id: 'f-' + spec.key, type: spec.type === 'url' ? 'url' : 'text', maxlength: spec.maxlen || 200, disabled: locked ? true : null, placeholder: spec.blank_clears || spec.blank_ok ? 'Off' : '' });
    el.value = draft[spec.key] == null ? '' : draft[spec.key];
    el.addEventListener('input', () => { set(spec.key, el.value); if (sw) sw.value = /^#[0-9a-f]{6}$/i.test(el.value) ? el.value : '#2ee6b6'; });
    let sw = null;
    if (isColor) {
      sw = h('input', { type: 'color', 'aria-label': 'Pick a colour', disabled: locked ? true : null, style: 'width:46px;padding:2px;flex:none' });
      sw.value = /^#[0-9a-f]{6}$/i.test(el.value) ? el.value : '#2ee6b6';
      sw.addEventListener('input', () => { el.value = sw.value; set(spec.key, sw.value); });
      return h('div', { style: 'display:flex;gap:8px' }, el, sw);
    }
    if (spec.type === 'url' && spec.upload) return h('div', {}, el, uploadButton(spec, el, locked));
    if (spec.multiline && !locked && window.RexEmojiPicker && typeof window.RexEmojiPicker.button === 'function') { try { return h('div', { class: 'emo-wrap' }, h('div', { class: 'emo-row' }, window.RexEmojiPicker.button(() => el)), el); } catch (e) { /* the picker is optional; the plain box below still works */ } }
    return el;
  }
  /* AI setup chat for AI automod. Only the chat is shown while it is open. The AI proposes settings and extra rules (checked again by the Worker and the bot);
     nothing changes until Apply, which puts them in the draft, closes the chat and shows the normal settings. Stop closes it without applying. */
  let aiForce = false;                       // "Run the setup again" opens the chat even on a server that already has AI automod on
  const AI_LABELS = { 'ai_automod.enabled': 'Turn AI automod on', 'ai_automod.evasion': 'Catch swear-filter dodging', 'ai_automod.redirect': 'Redirect buying and selling', 'ai_automod.channels': 'General chats to watch',
    'ai_automod.market_channel': 'Market channel', 'ai_automod.sensitivity': 'Sensitivity', 'ai_automod.keywords': 'Extra deal words', 'ai_automod.redirect_text': 'Redirect message', 'ai_automod.dm_text': 'DM tip message', 'ai_automod.blocked_extra': 'Extra words to watch' };
  const aiSetupOpen = () => aiForce || (!draft['ai_automod.setup_done'] && !draft['ai_automod.enabled']);
  function aiSetup(spec, locked) {
    const KEY = spec.key, LIMIT = 8;
    const box = h('div', { class: 'ai-setup' });
    const hist = [], pend = { changes: {}, rules: [] };
    const rid = () => 'r_' + Math.random().toString(16).slice(2, 10);
    function close(note) {
      aiForce = false; set(KEY, true);
      box.replaceChildren(h('div', { class: 'ai-done' }, note || 'Check everything below, change what you like, then Save.'));
      show(current, true);
    }
    async function stop() {
      const has = Object.keys(pend.changes).length || pend.rules.length;
      if (has && !(await rexDialog.confirm('Stop without applying?', 'The AI\u2019s suggestions so far will be thrown away and you\u2019ll fill the settings in by hand.', 'Stop', true))) return;
      close('You can fill in the settings by hand below.');
    }
    function apply() {
      Object.keys(pend.changes).forEach((k) => set(k, pend.changes[k]));
      if (pend.rules.length) {
        const cur = JSON.parse(JSON.stringify(draft['ai_rules.rules'] || []));
        pend.rules.forEach((r) => cur.push(Object.assign({}, r, { id: rid() })));
        set('ai_rules.rules', cur.slice(0, 500));
        set('ai_rules.enabled', true);
      }
      close(pend.rules.length ? 'Applied. The extra rules are in test mode: Rex only writes what it would have done in your log. Check them below, then Save.' : 'Applied. Check everything below, change what you like, then Save.');
    }
    function paint() {
      const log = h('div', { class: 'ai-log', 'aria-live': 'polite' });
      const add = (who, text) => { log.append(h('div', { class: 'ai-msg ' + who }, text)); log.scrollTop = log.scrollHeight; };
      add('rex', 'Tell me how you want it, in your own words. For example: "Stop people selling Roblox stuff in #general and send them to #market. Anyone who says they hate our server gets their last 2 days of messages deleted and a 1 hour timeout. People with a Minecraft server tag get the @Minecrafter role."');
      hist.forEach((m) => add(m.role === 'user' ? 'you' : 'rex', m.text));
      const input = h('textarea', { rows: 3, maxlength: 600, placeholder: 'Describe what you want...', 'aria-label': 'Describe your AI automod setup', disabled: locked ? true : null });
      const status = h('div', { class: 'muted small', role: 'status' });
      const turns = () => hist.filter((m) => m.role === 'user').length;
      const send = h('button', { type: 'button', class: 'btn sm', disabled: locked ? true : null }, 'Send');
      const stopB = h('button', { type: 'button', class: 'btn ghost sm', onclick: stop }, 'Stop');
      const applyB = h('button', { type: 'button', class: 'btn sm good', onclick: apply, style: 'display:none' }, 'Apply');
      const sum = h('div', { class: 'ai-sum', style: 'display:none' });
      function refresh() {
        const nc = Object.keys(pend.changes).length, nr = pend.rules.length;
        applyB.style.display = nc || nr ? '' : 'none';
        sum.style.display = nc || nr ? '' : 'none';
        sum.replaceChildren(h('b', {}, 'Apply will do this:'),
          h('ul', {}, Object.keys(pend.changes).map((k) => h('li', {}, AI_LABELS[k] || k)), pend.rules.map((r) => h('li', {}, 'Extra rule: ' + r.name + ' (starts in test mode)'))));
      }
      let busy = false;
      async function go() {
        const text = input.value.trim();
        if (!text || busy) return;
        busy = true; send.disabled = true; input.disabled = true; status.textContent = 'Thinking...';
        hist.push({ role: 'user', text });
        add('you', text); input.value = '';
        try {
          const r = await api('/api/ai/aimod-setup', { method: 'POST', body: { gid: guild.id, history: hist, pending: { changes: pend.changes, rules: pend.rules.map((x) => x.source || x.name) } } });
          if (!r.ok) { hist.pop(); status.textContent = r.message || 'The AI is not available right now.'; busy = false; send.disabled = false; input.disabled = false; return; }
          hist.push({ role: 'assistant', text: r.say });
          add('rex', r.say);
          Object.assign(pend.changes, r.changes || {});
          (r.rules || []).forEach((x) => pend.rules.push(x));
          pend.rules = pend.rules.slice(0, 40);
          refresh();
          status.textContent = r.note || (r.debug ? 'Debug (tell Zayaan): ' + String(r.debug).slice(0, 160) : '');
          if (turns() >= LIMIT) { status.textContent = 'That is as far as the chat goes. Press Apply to use what we have.'; busy = false; input.disabled = true; return; }
        } catch (e) { hist.pop(); status.textContent = (e && e.message) || 'Something went wrong. Try again.'; }
        busy = false; send.disabled = false; input.disabled = false; input.focus();
      }
      send.addEventListener('click', go);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
      box.replaceChildren(log, sum, input, h('div', { class: 'ai-actions' }, stopB, send, applyB), status);
      refresh();
    }
    if (!aiSetupOpen()) box.append(h('div', { class: 'ai-done' }, 'Set up with AI. Check everything below, change what you like, then Save.'));
    else paint();
    return box;
  }
  function aiAgain(locked) {
    return h('div', { class: 'ai-again' }, h('button', { type: 'button', class: 'btn ghost xs', disabled: locked ? true : null, onclick: () => { aiForce = true; set('ai_automod.setup_done', false); show(current, true); } }, 'Run the setup again'));
  }
  function control(spec, locked) {
    if (spec.key === 'ai_automod.setup_done') return aiSetup(spec, locked);
    switch (spec.type) {
      case 'toggle': return rocker(spec.key, locked);
      case 'text': case 'url': return textControl(spec, locked);
      case 'number': return stepper(spec, locked);
      case 'select': return (spec.options || []).length <= 4 ? segmented(spec, locked)
        : (() => { const el = h('select', { id: 'f-' + spec.key, disabled: locked ? true : null, onchange: (e) => { const o = spec.options.find((x) => String(x.value) === e.target.value); set(spec.key, o ? o.value : e.target.value); } }, spec.options.map((o) => h('option', { value: o.value }, o.label))); el.value = String(draft[spec.key]); return el; })();
      case 'channel': {
        const kinds = spec.kinds && spec.kinds.length ? spec.kinds : ['text', 'announcement'];
        const glyph = { text: '#', announcement: '!', voice: '~', category: '>' };
        return combo(spec, guild.channels.filter((c) => kinds.includes(c.type)).map((c) => ({ id: c.id, label: c.name, glyph: glyph[c.type], parent: c.parent, usable: c.usable !== false })), locked, 'None (off)');
      }
      case 'role': return combo(spec, guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, label: r.name, dot: r.color ? r.color.toString(16).padStart(6, '0') : '', usable: r.usable !== false })), locked, 'None');
      case 'user': { const el = h('input', { id: 'f-' + spec.key, type: 'text', inputmode: 'numeric', placeholder: 'Discord user ID', maxlength: 25, disabled: locked ? true : null, oninput: (e) => set(spec.key, e.target.value.trim()) }); el.value = draft[spec.key] ? String(draft[spec.key]) : ''; return el; }
      case 'tags': return tagControl(spec, locked);
      case 'tickettypes': return ticketTypes(spec, locked);
      case 'tpanels': return window.rexTicketPanels.control({ spec, locked, draft, set, guild, gid, tierOn, dirtyKeys });
      case 'appealcfg': return window.rexAppealCfg.control({ spec, locked, draft, set, guild });
      case 'ticketpanels': return ticketPanels(spec, locked);
      case 'applyforms': return applyForms(spec, locked);
      case 'roles': return rolesControl(spec, locked);
      case 'card': return cardControl(spec, locked);
      case 'airules': return window.rexRules.control({ value: draft[spec.key], set: (v) => set(spec.key, v), locked, guild, api });
      case 'channels': return channelsControl(spec, locked);
      case 'levelroles': return levelRolesControl(spec, locked);
      case 'creators': return window.rexCreators.control({ spec, locked, draft, set, guild, gid, tierOn, dirtyKeys });
      default: return h('span', { class: 'muted' }, 'Unsupported setting');
    }
  }
  function channelsControl(spec, locked) {
    const chosen = () => (Array.isArray(draft[spec.key]) ? draft[spec.key] : []);
    const chips = h('div', { class: 'chips' });
    const pick = h('select', { disabled: locked ? true : null, onchange: (e) => { const v = e.target.value; e.target.value = ''; if (v && !chosen().includes(v) && chosen().length < (spec.maxitems || 25)) { set(spec.key, chosen().concat([v])); paint(); } } });
    const paint = () => {
      chips.replaceChildren(...chosen().map((id) => { const c = guild.channels.find((x) => x.id === id); return h('button', { type: 'button', class: 'chip', disabled: locked ? true : null, onclick: () => { set(spec.key, chosen().filter((x) => x !== id)); paint(); } }, '#' + (c ? c.name : 'unknown'), h('span', { class: 'n' }, 'x')); }));
      if (!chosen().length) chips.append(h('span', { class: 'muted small' }, 'None chosen'));
      pick.replaceChildren(h('option', { value: '' }, 'Add a channel...'), ...guild.channels.filter((c) => (c.type === 'text' || c.type === 'announcement') && !chosen().includes(c.id)).map((c) => h('option', { value: c.id, disabled: c.usable === false ? true : null }, '#' + c.name + (c.usable === false ? ' (no access)' : ''))));
    };
    paint(); return h('div', { class: 'stack' }, pick, chips);
  }
  function levelRolesControl(spec, locked) {
    const rows = () => (Array.isArray(draft[spec.key]) ? draft[spec.key] : []);
    const box = h('div', { class: 'stack' });
    const roles = guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position);
    const paint = () => box.replaceChildren(...rows().map((r, i) => h('div', { style: 'display:flex;gap:8px;align-items:center' },
      h('span', { class: 'muted small' }, 'Level'), h('input', { type: 'number', min: 1, max: 1000, value: r.level, style: 'width:90px', disabled: locked ? true : null, oninput: (e) => { const n = parseInt(e.target.value, 10); const next = rows().map((x) => ({ ...x })); next[i].level = isNaN(n) ? 0 : n; set(spec.key, next); } }),
      (() => { const el = h('select', { disabled: locked ? true : null, style: 'flex:1', onchange: (e) => { const next = rows().map((x) => ({ ...x })); next[i].role = e.target.value; set(spec.key, next); } }, h('option', { value: '' }, 'Choose a role'), roles.map((x) => h('option', { value: x.id }, x.name))); el.value = r.role || ''; return el; })(),
      h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => { set(spec.key, rows().filter((_, j) => j !== i)); paint(); } }, 'x'))),
      rows().length < (spec.maxitems || 25) ? h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => { const next = rows().concat([{ level: (rows().reduce((m, x) => Math.max(m, x.level || 0), 0) || 0) + 5, role: '' }]); set(spec.key, next); paint(); } }, '+ Add a reward') : null);
    paint(); return box;
  }
  function cardControl(spec, locked) {
    const host = h('div', {});
    const on = () => draft[spec.key] && draft[spec.key].layers && draft[spec.key].layers.length;
    const paint = () => {
      if (!on() && !host.dataset.open) {
        host.replaceChildren(h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => { host.dataset.open = '1'; paint(); } }, 'Design an image card'));
        return;
      }
      host.dataset.open = '1';
      const ed = window.rexCard.editor(JSON.parse(JSON.stringify(draft[spec.key] || {})), { dis: locked, kind: String(spec.key).replace('_card', ''), onchange: (c) => set(spec.key, JSON.parse(JSON.stringify(c))) });
      host.replaceChildren(ed, h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => { set(spec.key, {}); delete host.dataset.open; paint(); } }, 'Remove the card'));
    };
    paint(); return host;
  }
  function hintFor(spec) {
    if (spec.type === 'url' || ((spec.type === 'text') && (spec.blank_clears || spec.blank_ok))) return 'Leave empty to turn this off.';
    return '';
  }
  function nameLine(spec, sectionLock) {
    return [spec.label, spec.tier !== 'free' && !sectionLock && !tierOn(spec.tier) ? tierBadge(spec.tier) : null];
  }
  function settingRow(spec, sectionLock) {
    const reason = sectionLock || lockReason(spec), locked = !!reason;
    const wide = spec.type === 'tpanels' || spec.type === 'appealcfg' || spec.type === 'tickettypes' || spec.type === 'ticketpanels' || spec.type === 'applyforms' || spec.type === 'card' || spec.type === 'airules' || spec.type === 'channels' || spec.type === 'levelroles' || spec.type === 'roles' || (spec.type === 'text' && spec.multiline) || spec.key === 'ai_automod.setup_done';
    return h('div', { class: 'set-row' + (locked ? ' locked' : '') + (wide ? ' wide' : '') },
      h('div', {}, h('label', { class: 'name', for: 'f-' + spec.key }, nameLine(spec, sectionLock)), h('div', { class: 'desc' }, spec.description),
        hintFor(spec) ? h('div', { class: 'hint' }, hintFor(spec)) : null,
        locked && reason === 'tier' && !sectionLock ? h('div', { class: 'hint' }, 'Needs ' + TIER_LABEL[spec.tier] + ' on this server.') : null,
        h('div', { class: 'err-text', id: 'err-' + spec.key, role: 'alert' }, errors[spec.key] || '')),
      h('div', { class: 'ctl' }, control(spec, locked)));
  }
  function switchCard(spec, sectionLock) {
    const locked = !!(sectionLock || lockReason(spec));
    return h('div', { class: 'switch-card' + (draft[spec.key] ? ' on' : '') + (locked ? ' locked' : '') },
      h('div', {}, h('div', { class: 'name' }, nameLine(spec, sectionLock)), h('div', { class: 'desc' }, spec.description), h('div', { class: 'err-text', id: 'err-' + spec.key, role: 'alert' }, errors[spec.key] || '')),
      rocker(spec.key, locked));
  }

  /* ---------------------------------------------------------------- sections */
  const SURF = ['well', 'frame', 'slab'];
  /* one broken setting must never blank the whole section: it shows a small notice and the rest still loads */
  const safeRow = (s, fn) => { try { return fn(); } catch (e) { console.error('Setting failed to draw:', s.key, e); return h('div', { class: 'hint bad', role: 'alert' }, '"' + (s.label || s.key) + '" could not load. Reload the page, and tell us if it keeps happening.'); } };
  function settingsSection(sec) {
    const secLock = !tierOn(sec.tier) ? 'tier' : (sec.perm === 'admin' && !canAdmin ? 'perm' : null);
    const box = h('div', {});
    if (secLock === 'tier') box.append(h('div', { class: 'tier-lock' }, h('span', {}, 'This section needs ' + TIER_LABEL[sec.tier] + ' on this server.'),
      h('a', { href: '#premium' }, 'Redeem a code'), h('a', { href: '/premium#' + sec.tier }, 'See what is included')));
    else if (secLock === 'perm') box.append(h('div', { class: 'tier-lock' }, 'Changing these settings needs the Administrator permission in Discord.'));
    if (sec.settings.length === 1 && sec.settings[0].type === 'builder') {
      box.append(rexBuilder.mount({ spec: sec.settings[0], draft, set, guild, errors, locked: !!secLock || !!lockReason(sec.settings[0]), unlimited: tierOn('ultra') || tierOn('priority') }));
      return box;
    }
    const groups = [];
    const shown = sec.settings.filter((s) => tierOn(s.tier));
    const hiddenN = sec.settings.length - shown.length;
    shown.forEach((s) => {
      const name = s.group || '';
      let g = groups.find((x) => x.name === name);
      if (!g) { g = { name, items: [] }; groups.push(g); }
      g.items.push(s);
    });
    const setupOpen = sec.id === 'aimod' && !secLock && aiSetupOpen();
    groups.forEach((g, gi) => {
      if (setupOpen && !g.items.some((x) => x.key === 'ai_automod.setup_done')) return;      // while the AI chat is open, it is the only thing on the page
      if (sec.id === 'aimod' && !setupOpen && g.items.some((x) => x.key === 'ai_automod.setup_done')) return;      // once set up, the chat row is just clutter
      const isSw = (s) => s.type === 'toggle' && s.key !== 'ai_automod.setup_done';
      const toggles = g.items.filter(isSw), rest = g.items.filter((s) => !isSw(s));
      const surface = g.name ? SURF[gi % SURF.length] : '';
      const fold = sec.id === 'aimod' && g.name === 'More options';      // rarely needed settings stay folded away
      const node = fold ? h('details', { class: 'group more-opts' }, h('summary', {}, 'More options (' + g.items.length + ')')) : h('div', { class: 'group ' + surface }, g.name ? h('h3', {}, g.name) : null);
      const setupRow = rest.find((s) => s.key === 'ai_automod.setup_done');
      if (setupRow) { node.append(safeRow(setupRow, () => settingRow(setupRow, secLock))); rest.splice(rest.indexOf(setupRow), 1); }
      if (toggles.length) node.append(h('div', { class: 'switch-grid' }, toggles.map((s) => safeRow(s, () => switchCard(s, secLock)))));
      if (rest.length) node.append(h('div', { style: toggles.length ? 'margin-top:12px' : '' }, rest.map((s) => safeRow(s, () => settingRow(s, secLock)))));
      box.append(node);
    });
    if (sec.id === 'aimod' && !secLock && !setupOpen) box.append(aiAgain(false));
    if (!secLock && (sec.id === 'tickets' || sec.id === 'verification')) box.append(panelCard(sec.id === 'tickets' ? 'ticket' : 'verify'));
    if (!secLock && sec.settings.some((x) => x.key === 'application_forms')) box.append(panelCard('apply'));
    if (hiddenN > 0 && !ownerOverride) box.append(h('p', { class: 'muted small more-plans' }, hiddenN + ' more option' + (hiddenN === 1 ? '' : 's') + ' in this section come with a higher plan. ', h('a', { href: '/premium' }, 'See plans')));
    if (!secLock && sec.id === 'protection') box.append(lockdownCard());
    return box;
  }
  function lockdownCard() {
    const why = h('input', { type: 'text', maxlength: 200, placeholder: 'Reason (optional)' }), out = h('div', { class: 'hint', role: 'status' });
    const go = async (kind) => {
      if (kind === 'lockdown' && !(await rexDialog.confirm('Lock the whole server?', 'Every text channel will stop letting @everyone talk until you lift the lockdown.', 'Lock it down', true))) return;
      out.textContent = 'Asking Rex...';
      try {
        const r = await api('/api/guilds/' + gid + '/panel', { method: 'POST', body: { kind, channel: '0', reason: why.value } });
        const res = await waitForResult(r.id);
        out.textContent = res.ok ? (res.notes && res.notes[0]) || 'Done.' : (Object.values(res.errors || {})[0] || 'Rex could not do that.');
      } catch (e) { out.textContent = e.message; }
    };
    return h('div', { class: 'group frame', style: 'margin-top:16px' }, h('h3', {}, 'Emergency lockdown'), h('p', { class: 'muted small' }, 'Stops everyone talking in every channel, and lifts it again. Needs Rex to have Manage Channels.'),
      h('div', { class: 'stack' }, why, h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, h('button', { type: 'button', class: 'btn danger', onclick: () => go('lockdown') }, 'Lock down'), h('button', { type: 'button', class: 'btn ghost', onclick: () => go('unlock') }, 'Lift lockdown')), out));
  }
  function panelCard(kind) {
    const label = kind === 'ticket' ? 'ticket panel' : kind === 'apply' ? 'application' : 'verification panel';
    const chans = guild.channels.filter((c) => c.type === 'text' || c.type === 'announcement');
    const sel = h('select', {}, h('option', { value: '' }, 'Choose a channel'), chans.map((c) => h('option', { value: c.id }, '#' + c.name)));
    const extra = kind === 'ticket' ? (original.ticket_panels || []).filter((p) => p.id) : [];
    const forms = kind === 'apply' ? (original.application_forms || []).filter((f) => f.id) : [];
    const which = kind === 'apply' ? h('select', { 'aria-label': 'Which application' }, h('option', { value: '' }, forms.length ? 'Choose an application' : 'Save an application form first'), forms.map((f) => h('option', { value: f.id }, f.what || f.name || f.id)))
      : extra.length ? h('select', { 'aria-label': 'Which panel' }, h('option', { value: '' }, 'Main panel'), extra.map((p) => h('option', { value: p.id }, p.name || p.title || p.id))) : null;
    const out = h('div', { class: 'hint', role: 'status' });
    const btn = h('button', { type: 'button', class: 'btn', onclick: async () => {
      if (!sel.value) { out.textContent = 'Pick a channel first.'; return; }
      if (kind === 'apply' && !which.value) { out.textContent = 'Pick which application to post.'; return; }
      if (dirtyKeys().length) { out.textContent = 'Save your changes first, so the panel uses them.'; return; }
      btn.disabled = true; out.textContent = 'Asking Rex...';
      try {
        const r = await api('/api/guilds/' + gid + '/panel', { method: 'POST', body: { kind, channel: sel.value, panel: which ? which.value : '' } });
        const res = await waitForResult(r.id);
        out.textContent = res.ok ? (res.notes && res.notes[0]) || 'Posted.' : (Object.values(res.errors || {})[0] || 'Rex could not post it.');
      } catch (e) { out.textContent = e.message; }
      btn.disabled = false;
    } }, 'Post the ' + label);
    return h('div', { class: 'group frame', style: 'margin-top:16px' }, h('h3', {}, 'Publish the ' + label), h('p', { class: 'muted small' }, 'Posts a fresh panel in the channel you pick, using the settings above.'), h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:center' }, which, sel, btn), out);
  }
  function tierStatus() {
    return h('div', { class: 'tier-status' }, ['premium', 'priority', 'ultra'].map((t) => {
      const st = guild.tiers[t] || {};
      return h('div', { class: st.active ? 'on' : '' }, h('div', {}, tierBadge(t)), h('b', { style: 'display:block;margin-top:8px' }, st.active ? 'Active' : 'Not active'),
        h('span', { class: 'muted small' }, st.active ? (st.inherited ? 'Included with a higher tier' : st.expires ? 'Until ' + fmtDate(st.expires) : 'Never expires') : 'Redeem a code to unlock'));
    }));
  }
  function premiumSection() {
    const box = h('div', {}, tierStatus());
    if (canAdmin) box.append(h('div', { class: 'frame', style: 'max-width:560px' }, h('h3', {}, 'Redeem a code'),
      redeemWidget(me.guilds, gid, () => { setTimeout(refresh, 800); })));
    else box.append(h('p', { class: 'muted' }, 'Redeeming a code needs Administrator in this server.'));
    return box;
  }
  async function invitesSection() {
    const box = h('div', { class: 'stack' }, h('div', { class: 'skel', style: 'height:140px' }));
    if (!draft.invite_tracker) {
      box.replaceChildren(h('div', { class: 'well' }, h('b', {}, 'The invite tracker is off'), h('p', { class: 'muted' }, 'Turn on "Invite tracker" in the Community tab. Rex needs the Manage Server permission to read invites.'),
        h('button', { class: 'btn', type: 'button', onclick: () => show('community') }, 'Go to Community')));
      return box;
    }
    let data = null;
    try { data = (await api('/api/guilds/' + encodeURIComponent(gid) + '/invites')).data; } catch (e) { box.replaceChildren(h('p', { class: 'muted' }, e.message)); return box; }
    if (!data) { box.replaceChildren(h('div', { class: 'well center' }, h('p', { class: 'muted', style: 'margin:0' }, 'Rex has not sent invite data yet. It appears within a couple of minutes of turning the tracker on, then updates as people join.'))); return box; }
    const t = data.totals || {};
    const stat = (n, l) => h('div', { class: 'stat' }, h('b', {}, fmtNum(n || 0)), h('span', {}, l));
    const send = async (action, user, amount) => {
      try { await api('/api/guilds/' + encodeURIComponent(gid) + '/invite-edit', { method: 'POST', body: { action, user, amount } }); toast('Sent to Rex. The table updates in a minute.', 'good'); }
      catch (e) { toast(e.message, 'bad'); }
    };
    const edit = (r) => async () => {
      const amt = window.prompt('Add how many invites for ' + r.name + '? Use a minus number to remove. Type "reset" to clear the bonus.', '1');
      if (amt === null) return;
      if (String(amt).trim().toLowerCase() === 'reset') return send('reset', r.id);
      const n = parseInt(amt, 10);
      if (!n) return;
      send(n > 0 ? 'add' : 'remove', r.id, Math.abs(n));
    };
    const max = Math.max(1, ...(data.codes || []).map((c) => c.uses));
    box.replaceChildren(
      h('div', { class: 'stat-row' }, stat(t.joins, 'Joins tracked'), stat(t.here, 'Still here'), stat(t.left, 'Left'), stat(t.fake, 'Fake (bots / new accounts)')),
      h('div', { class: 'well' }, h('h3', {}, 'Top inviters'), (data.top || []).length ? h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, ['#', 'Member', 'Regular', 'Left', 'Fake', 'Total', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, data.top.map((r, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, r.name), h('td', {}, fmtNum(r.regular)), h('td', {}, fmtNum(r.left)), h('td', {}, fmtNum(r.fake)), h('td', {}, h('b', {}, fmtNum(r.total))),
          h('td', {}, canAdmin ? h('button', { class: 'btn ghost sm', type: 'button', onclick: edit(r) }, 'Edit') : null))))) : h('p', { class: 'muted' }, 'Nobody has invited anyone yet.'),
        h('p', { class: 'muted small' }, 'Edit adds or removes bonus invites. To mark a join as fake or real, use the Recent joins table.')),
      (data.codes || []).length ? h('div', { class: 'well' }, h('h3', {}, 'Invite links'), data.codes.map((c) => h('div', { style: 'margin-bottom:12px' },
        h('div', { style: 'display:flex;justify-content:space-between;gap:10px' }, h('span', {}, 'discord.gg/' + c.code, h('span', { class: 'muted' }, '  ' + (c.by || ''))), h('b', {}, fmtNum(c.uses) + ' uses')),
        h('div', { style: 'height:8px;border-radius:6px;background:rgba(var(--glow),.15);overflow:hidden' }, h('i', { style: 'display:block;height:100%;background:rgb(var(--glow));width:' + Math.round(c.uses / max * 100) + '%' })))) ) : null,
      h('div', { class: 'well' }, h('h3', {}, 'Recent joins'), (data.recent || []).length ? h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, ['Member', 'Invited by', 'Link', 'When', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, data.recent.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, r.by || 'Unknown'), h('td', {}, r.code || '-'), h('td', {}, timeAgo(r.ts)),
          h('td', {}, r.fake ? h('span', { class: 'badge' }, 'fake' + (r.why ? ': ' + r.why : '')) : r.guess ? h('span', { class: 'badge' }, 'guess') : null,
            canAdmin ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => send(r.fake ? 'real' : 'fake', r.id) }, r.fake ? 'Mark real' : 'Mark fake') : null)))))
        : h('p', { class: 'muted' }, 'No joins yet.')),
      h('p', { class: 'muted small' }, 'Last updated ' + timeAgo(data.ts) + '.'));
    return box;
  }
  async function transcriptsSection() {
    const box = h('div', {}, h('div', { class: 'skel', style: 'height:120px' }));
    if (!tierOn('premium')) {
      box.replaceChildren(h('div', { class: 'tier-lock' }, h('span', {}, 'Ticket transcripts as a web link need Premium or higher.'), h('a', { href: '#premium' }, 'Redeem a code')),
        h('p', { class: 'muted' }, 'When someone closes a ticket, Rex saves it as a page that looks like Discord. Premium and Priority keep it for 30 days, Ultra keeps it until you delete it.'));
      return box;
    }
    let items = [];
    try { items = (await api('/api/guilds/' + encodeURIComponent(gid) + '/transcripts')).items || []; } catch (e) { box.replaceChildren(h('p', { class: 'muted' }, e.message)); return box; }
    if (!items.length) { box.replaceChildren(h('div', { class: 'well center' }, h('p', { class: 'muted', style: 'margin:0' }, 'No transcripts yet. They appear here when a ticket is closed.'))); return box; }
    const origin = location.origin;
    box.replaceChildren(h('p', { class: 'muted' }, guild.tiers.ultra && guild.tiers.ultra.active ? 'Ultra keeps transcripts until you delete them.' : 'Transcripts are kept for 30 days. Ultra keeps them until deleted.'),
      h('div', { class: 'ledger' }, items.map((it) => h('div', { class: 'tr-item' },
        h('div', { class: 'grow' }, h('b', {}, '#' + it.ch), h('div', { class: 'muted small' }, it.n + ' messages, closed ' + timeAgo(it.t) + ' by ' + (it.by || 'someone') + (it.exp ? ', expires ' + fmtDate(it.exp) : ', kept until deleted'))),
        h('a', { class: 'btn ghost sm', href: '/transcript?id=' + encodeURIComponent(it.id), target: '_blank', rel: 'noopener' }, 'Open'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(origin + '/transcript?id=' + it.id); toast('Link copied.', 'good'); } catch (e) { toast(origin + '/transcript?id=' + it.id); } } }, icon('link', 15), ' Copy link'),
        canAdmin ? h('button', { class: 'btn danger sm', type: 'button', onclick: async () => {
          if (!(await rexDialog.confirm('Delete this transcript?', 'The link will stop working.', 'Delete', true))) return;
          try { await api('/api/transcript?id=' + encodeURIComponent(it.id), { method: 'DELETE' }); toast('Transcript deleted.', 'good'); show(current, true); } catch (e) { toast(e.message, 'bad'); }
        } }, icon('trash', 15)) : null))));
    return box;
  }
  const confirmIdentity = async (info) => {
    const what = (info.labels || []).join(', ') || 'a protection setting';
    let sent;
    try { sent = await api('/api/verify/send', { method: 'POST', body: { changes: what, server: info.server || '' } }); } catch (e) { toast(e.message, 'bad'); return false; }
    if (!sent.ok) { toast('Could not send the email just now. Try again in a moment.', 'bad'); return false; }
    for (let tries = 0; tries < 5; tries++) {
      const code = await rexDialog.prompt('Confirm it\'s you', 'You are changing ' + what + '. We emailed a 6-digit code to ' + sent.masked + '. It lasts 10 minutes.', { ok: 'Confirm', input: { placeholder: '6-digit code', maxlength: 6 } });
      if (code === null) return false;
      try {
        const r = await api('/api/verify/check', { method: 'POST', body: { code } });
        if (r.ok) return true;
        if (r.reason === 'expired' || r.reason === 'too_many') { toast('That code has expired. Press Save again for a new one.', 'bad'); return false; }
        toast('Wrong code. ' + (r.left || 0) + ' tries left.', 'bad');
      } catch (e) { toast(e.message, 'bad'); return false; }
    }
    return false;
  };

  // Every feature Rex has. key = a switch that really exists in the settings; on = how to tell it is set up when there is no switch; cmd = only used from Discord.
  const FEATURES = [
    ['Moderation & security', [
      { n: 'Anti Raid', d: 'Spots join bursts and acts on them. Includes the raid, new-account and spam preferences for Priority servers.', sec: 'guardian', tier: 'ultra', key: 'guard_raid' },
      { n: 'Anti Betray', d: 'Backups every 10 minutes and protection against staff turning on the server.', sec: 'guardian', tier: 'ultra', key: 'guard_betray' },
      { n: 'Anti-spam', d: 'Removes message floods.', sec: 'protection', tier: 'premium', key: 'anti_spam' },
      { n: 'Anti-link', d: 'Removes links people should not post.', sec: 'protection', tier: 'premium', key: 'anti_link' },
      { n: 'Anti-swear', d: 'Removes swearing.', sec: 'protection', tier: 'premium', key: 'anti_swear' },
      { n: 'Anti-ping', d: 'Stops mass pings.', sec: 'protection', tier: 'premium', key: 'anti_ping_enabled' },
      { n: 'Discord AutoMod', d: 'Rex sets up Discord\'s own AutoMod rules.', sec: 'protection', tier: 'premium', key: 'automod_native' },
      { n: 'Anti-alt', d: 'Watches for new alt accounts joining.', sec: 'protection', tier: 'premium', key: 'anti_alt' },
      { n: 'Stop new bots', d: 'Strips a new bot\'s permissions until a moderator allows it.', sec: 'protection', tier: 'premium', key: 'bot_gate_enabled' },
      { n: 'Honeypot', d: 'A trap channel that catches bots and spammers.', sec: 'protection', tier: 'premium', on: (d) => !!d.honeypot_channel },
      { n: 'AI automod', d: 'Catches swear-dodging and redirects buying and selling.', sec: 'aimod', tier: 'ultra', key: 'ai_automod.enabled' },
      
      { n: 'Security alerts and logs', d: 'New-account, join-burst, channel and role delete alerts, and edit and delete logs.', sec: 'ultra', tier: 'ultra', on: (d) => !!(d['ultra_options.raid_alerts'] || d['ultra_options.new_account_alerts'] || d['ultra_options.channel_delete_alerts'] || d['ultra_options.message_delete_logs']) },
      { n: 'Music', d: 'Free music in a voice channel with a control panel. Start it with /music-setup in Discord.', sec: 'music', tier: 'free' },
      { n: 'Audit watch', d: 'Handles bans, kicks and timeouts made without Rex.', sec: 'appeals', tier: 'free', key: 'audit_handling' },
      { n: 'Punishment IDs', d: 'Every punishment gets an ID you can look up.', cmd: true, tier: 'free' },
      { n: 'Mod Toolkit', d: '63 moderation tools in Discord.', cmd: true, tier: 'free' },
    ]],
    ['Server setup', [
      { n: 'Quick setup', d: 'Builds a whole server layout from a preset.', sec: 'quicksetup', tier: 'free' },
      { n: 'Welcome & Leave', d: 'Welcome and goodbye messages, and the boost message.', sec: 'welcome', tier: 'free', on: (d) => !!d.welcome_channel },
      { n: 'Verification', d: 'A verification gate, with a Roblox one too.', sec: 'verification', tier: 'free', on: (d) => !!d.verification_channel },
      { n: 'Staff Roles', d: 'Admin, owner, moderator and ticket staff roles.', sec: 'staff', tier: 'premium' },
      { n: 'Logs & Reports', d: 'Mod log, server log and report channels.', sec: 'logs', tier: 'free', on: (d) => !!(d.modlog || d.serverlog) },
      { n: 'Auto-publish', d: 'Publishes announcement channels for you.', sec: 'community', tier: 'free', on: (d) => Array.isArray(d.publisher_channels) && d.publisher_channels.length > 0 },
      { n: 'Reaction roles', d: 'Roles from reactions, set up in Discord.', cmd: true, tier: 'free' },
    ]],
    ['Tickets & applications', [
      { n: 'Tickets', d: 'Ticket panels, types and transcripts.', sec: 'tickets', tier: 'free', on: (d) => !!d.ticket_category },
      { n: 'Ban Appeals', d: 'Lets banned people appeal.', sec: 'appeals', tier: 'free', key: 'appeals_enabled' },
      { n: 'Applications', d: 'Mod application forms.', sec: 'modapps', tier: 'free', key: 'mod_applications_enabled' },
      { n: 'Support tickets', d: 'Support help from Discord.', cmd: true, tier: 'free' },
    ]],
    ['Community & fun', [
      { n: 'Levels & XP', d: 'Message and voice XP, level rewards.', sec: 'levels', tier: 'free', key: 'levels_enabled' },
      { n: 'Economy', d: 'Coins, daily rewards and work.', sec: 'community', tier: 'free', key: 'economy_enabled' },
      { n: 'Games', d: '10 games that earn coins.', sec: 'community', tier: 'free', key: 'games_enabled' },
      { n: 'Counting', d: 'A channel where members count upwards together.', sec: 'community', tier: 'free', on: (d) => !!d.counting_channel },
      { n: 'Invite tracker', d: 'Who invited whom, with a leaderboard.', sec: 'community', tier: 'free', key: 'invite_tracker' },
      { n: 'Creator alerts', d: 'Notifies your server when creators post.', sec: 'alerts', tier: 'free', on: (d) => !!d.alerts_channel },
      { n: 'Giveaways', d: 'Started with /giveaway in Discord.', cmd: true, tier: 'free' },
      { n: 'Polls & reminders', d: 'Started with commands in Discord.', cmd: true, tier: 'free' },
      { n: 'Advent calendar', d: 'A daily calendar for December.', cmd: true, tier: 'free' },
    ]],
    ['Automation & customization', [
      { n: 'Custom Commands', d: 'Build your own slash commands with options and variables.', sec: 'commands', tier: 'premium', on: (d) => Array.isArray(d.builder_commands) && d.builder_commands.length > 0 },
      { n: 'Events', d: 'Triggers and timed automations.', sec: 'events', tier: 'premium', on: (d) => Array.isArray(d.builder_events) && d.builder_events.length > 0 },
      { n: 'Variables', d: 'Store data and use it anywhere.', sec: 'variables', tier: 'free', page: true },
      { n: 'Messages', d: 'Edit every message Rex sends.', sec: 'messages', tier: 'free', page: true },
      { n: 'Bot Branding', d: 'Avatar, name, embed colours and webhooks.', sec: 'branding', tier: 'ultra' },
    ]],
    ['Connections & extras', [
      { n: 'Roblox game link', d: 'In-game rewards for level-ups and linking.', sec: 'roblox', tier: 'ultra', on: (d) => !!(d.roblox_levelup_stat || d.roblox_levelup_amount || d.roblox_verify_amount) },
      { n: 'Analytics', d: 'Activity reports in a channel.', sec: 'analytics', tier: 'premium', on: (d) => !!d.stats_channel },
      { n: 'Owner AI', d: 'Answers owners only, when pinged.', cmd: true, tier: 'free' },
    ]],
  ];
  function modulesSection() {
    const state = { q: '', f: 'all' };
    const all = FEATURES.flatMap(([g, list]) => list.map((x) => Object.assign({ g }, x)));
    const isOn = (x) => x.key ? !!draft[x.key] : x.on ? !!x.on(draft) : null;
    const locked = (x) => x.tier !== 'free' && !tierOn(x.tier);
    const exists = (x) => x.cmd || x.page || secs().some((y) => y.id === x.sec) || (locked(x));
    const body = h('div', { class: 'stack' });
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search ' + all.length + ' modules…', 'aria-label': 'Search modules' });
    const chips = h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' });
    const paint = () => {
      chips.replaceChildren(...[['all', 'All'], ['on', 'On'], ['off', 'Off'], ['locked', 'Needs a plan']].map(([v, t]) =>
        h('button', { type: 'button', class: 'btn sm ' + (state.f === v ? '' : 'ghost'), onclick: () => { state.f = v; paint(); draw(); } }, t)));
    };
    const card = (x) => {
      const lock = locked(x), on = isOn(x);
      const head = h('div', { class: 'row' }, h('b', { class: 'grow' }, x.n));
      if (x.tier !== 'free') head.append(h('span', { class: 'badge' }, TIER_LABEL[x.tier] || x.tier));
      if (!lock && x.key) head.append(rocker(x.key, false));
      else if (!lock && on !== null) head.append(h('span', { class: 'badge ' + (on ? 'good' : '') }, on ? 'On' : 'Off'));
      else if (x.cmd) head.append(h('span', { class: 'badge' }, 'Discord only'));
      let btn;
      if (lock) btn = h('a', { class: 'btn ghost sm', href: '/premium' }, 'See plans');
      else if (x.cmd) btn = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => go('messages') }, 'Edit its messages');
      else btn = h('button', { class: 'btn sm' + (on ? ' ghost' : ''), type: 'button', onclick: () => go(x.sec) }, on ? 'Open' : 'Set up');
      return h('div', { class: 'well' + (lock ? ' mod-lock' : ''), style: 'display:grid;gap:8px' + (lock ? ';opacity:.7' : '') }, head, h('div', { class: 'muted small' }, x.d), btn);
    };
    const draw = () => {
      const q = state.q.trim().toLowerCase();
      const pass = (x) => (!q || (x.n + ' ' + x.d).toLowerCase().includes(q)) &&
        (state.f === 'all' || (state.f === 'locked' ? locked(x) : state.f === 'on' ? !locked(x) && isOn(x) === true : !locked(x) && isOn(x) === false));
      const out = [];
      FEATURES.forEach(([g]) => {
        const list = all.filter((x) => x.g === g && exists(x) && pass(x));
        if (list.length) out.push(h('h3', {}, g + ' · ' + list.length), h('div', { class: 'grid-3' }, list.map(card)));
      });
      body.replaceChildren(...(out.length ? out : [h('p', { class: 'muted' }, 'Nothing matches.')]));
    };
    search.addEventListener('input', () => { state.q = search.value; draw(); });
    paint(); draw();
    return h('div', { class: 'stack' }, h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' }, h('div', { class: 'grow', style: 'min-width:180px' }, search)), chips, body);
  }
  async function webhooksPanel() {
    const box = h('div', { class: 'well', style: 'margin-top:18px' }, h('div', { class: 'skel', style: 'height:80px' }));
    const base = '/api/guilds/' + encodeURIComponent(gid);
    let d, msgs;
    try { d = await api(base + '/webhooks'); msgs = (await api(base + '/messages')).custom || []; } catch (e) { box.replaceChildren(h('p', { class: 'muted' }, e.message)); return box; }
    const chans = guild.channels.filter((c) => c.type === 'text' || c.type === 'announcement');
    const redo = () => show(current, true);
    let editing = null;
    const form = h('div', { hidden: true, class: 'stack' });
    const list = h('div', { class: 'stack' });
    const drawList = () => list.replaceChildren(...(d.items.length ? d.items.map((x) => h('div', { class: 'tr-item' },
      x.avatar ? h('img', { src: x.avatar, alt: '', width: 36, height: 36, style: 'border-radius:50%;object-fit:cover' }) : h('span', { class: 'badge' }, '?'),
      h('div', { class: 'grow' }, h('b', {}, x.name), h('div', { class: 'muted small' }, '#' + ((chans.find((c) => c.id === x.channel) || {}).name || 'unknown') + (x.message ? '  -  {' + x.message + '_msg}' : '  -  no message yet'))),
      h('button', { class: 'btn sm', type: 'button', disabled: !canAdmin || !x.message, onclick: async () => {
        try { const r = await api(base + '/webhooks?send=' + x.id, { method: 'POST', body: {} }); const res = await waitForResult(r.id); toast(res.ok ? 'Sent.' : (Object.values(res.errors || {})[0] || 'That did not work.'), res.ok ? 'good' : 'bad'); } catch (e) { toast(e.message, 'bad'); } } }, 'Send now'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => edit(x) }, 'Edit'))) : [h('p', { class: 'muted' }, 'No webhook senders yet.')]));
    function edit(x) {
      editing = x ? Object.assign({}, x) : { id: '', name: '', avatar: '', channel: '', message: '' };
      const err = h('div', { class: 'err-text', role: 'alert' });
      const name = h('input', { type: 'text', maxlength: 80, value: editing.name, placeholder: 'Display name', 'aria-label': 'Display name' });
      const ch = h('select', { 'aria-label': 'Channel' }, h('option', { value: '' }, 'Pick a channel'), chans.map((c) => h('option', { value: c.id }, '#' + c.name)));
      ch.value = editing.channel;
      const ms = h('select', { 'aria-label': 'Message' }, h('option', { value: '' }, msgs.length ? 'Pick a message' : 'Make a message in the Messages tab first'), msgs.map((m) => h('option', { value: m.name }, m.name + '_msg')));
      ms.value = editing.message;
      const thumb = h('img', { alt: '', width: 56, height: 56, style: 'border-radius:50%;object-fit:cover;' + (editing.avatar ? '' : 'display:none') }); if (editing.avatar) thumb.src = editing.avatar;
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', style: 'display:none' });
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0]; file.value = ''; if (!f) return;
        try { const data = await window.rexCrop.open(f, 512, 512); if (!data) return; const r = await api('/api/upload', { method: 'POST', body: { data } }); editing.avatar = r.url; thumb.src = r.url; thumb.style.display = ''; } catch (e) { err.textContent = e.message; }
      });
      const save = h('button', { class: 'btn', type: 'button', disabled: !canAdmin, onclick: async () => {
        err.textContent = '';
        try { await api(base + '/webhooks', { method: editing.id ? 'PUT' : 'POST', body: { id: editing.id, name: name.value, avatar: editing.avatar, channel: ch.value, message: ms.value } }); toast('Saved.', 'good'); redo(); } catch (e) { err.textContent = e.message; } } }, 'Save sender');
      const del = editing.id ? h('button', { class: 'btn danger', type: 'button', disabled: !canAdmin, onclick: async () => {
        try { await api(base + '/webhooks?id=' + editing.id, { method: 'DELETE' }); toast('Deleted.', 'good'); redo(); } catch (e) { err.textContent = e.message; } } }, 'Delete') : null;
      form.hidden = false;
      form.replaceChildren(h('b', {}, editing.id ? 'Edit sender' : 'New sender'), h('div', { class: 'row' }, thumb, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => file.click() }, 'Upload and crop a picture'), file),
        h('div', { class: 'grid-2' }, h('label', {}, 'Display name', name), h('label', {}, 'Channel', ch), h('label', {}, 'Message to send', ms)), err, h('div', { class: 'row' }, save, del));
    }
    drawList();
    box.replaceChildren(h('div', { class: 'row' }, h('h3', { class: 'grow', style: 'margin:0' }, 'Webhook messages'),
      h('button', { class: 'btn sm', type: 'button', disabled: !canAdmin || d.items.length >= d.max, onclick: () => edit(null) }, 'New sender')),
      h('p', { class: 'muted small' }, 'Send a message from the Messages tab as its own sender, with its own name and picture, from here whenever you like.'), list, form);
    return box;
  }
  async function messagesSection() {
    const box = h('div', { class: 'stack' }, h('div', { class: 'skel', style: 'height:120px' }));
    const base = '/api/guilds/' + encodeURIComponent(gid) + '/messages';
    let d;
    try { d = await api(base); } catch (e) { box.replaceChildren(h('p', { class: 'muted' }, e.message)); return box; }
    const redo = () => show(current, true);
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const md = (t) => esc(t).replace(/\{([a-z0-9_.\[\]]+)\}/gi, '<span class="mv">{$1}</span>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\|\|(.+?)\|\|/g, '<span class="spoiler">$1</span>').replace(/\n/g, '<br>');
    let cur = null;   // {kind:'premade'|'custom', key|name, group, content, embeds, isNew}
    const editor = h('div', { class: 'well', hidden: true });
    const list = h('div', { class: 'stack' });
    const q = h('input', { type: 'search', placeholder: 'Search messages', 'aria-label': 'Search messages' });
    const rows = () => {
      const all = d.premade.map((m) => ({ kind: 'premade', key: m.key, label: m.name, group: m.group || 'Other', premade: m }))
        .concat(d.custom.map((m) => ({ kind: 'custom', key: m.name, label: m.name + '_msg', group: m.group || 'Custom', custom: m })));
      const t = q.value.trim().toLowerCase();
      return all.filter((r) => !t || r.label.toLowerCase().includes(t) || r.group.toLowerCase().includes(t));
    };
    const draw = () => {
      const groups = {};
      rows().forEach((r) => { (groups[r.group] = groups[r.group] || []).push(r); });
      const names = Object.keys(groups).sort();
      list.replaceChildren(...(names.length ? names.map((g) => h('details', { open: !!q.value.trim() }, h('summary', {}, g + ' (' + groups[g].length + ')'),
        groups[g].map((r) => h('div', { class: 'tr-item' },
          h('div', { class: 'grow' }, h('b', {}, r.label), ' ', h('span', { class: 'badge' }, r.kind === 'premade' ? (d.over[r.key] ? 'Premade, edited' : 'Premade') : 'Custom'),
            r.kind === 'premade' && r.premade.sensitive ? h('span', { class: 'badge' }, 'Email check to edit') : null,
            r.kind === 'premade' && r.premade.desc ? h('div', { class: 'muted small' }, r.premade.desc) : r.kind === 'custom' ? h('div', { class: 'muted small' }, 'Use {' + r.key + '_msg}') : null),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => open(r) }, 'Edit'))))) : [h('p', { class: 'muted' }, 'Nothing matches.')]));
    };
    const open = (r) => {
      if (r.kind === 'premade') { const o = d.over[r.key] || r.premade; cur = { kind: 'premade', key: r.key, label: r.label, vars: r.premade.vars || [], content: o.content || '', embeds: JSON.parse(JSON.stringify(o.embeds || [])) }; }
      else cur = { kind: 'custom', key: r.key, label: r.label, group: r.custom.group, vars: [], content: r.custom.content || '', embeds: JSON.parse(JSON.stringify(r.custom.embeds || [])) };
      drawEditor(); editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    const startNew = () => { cur = { kind: 'custom', isNew: true, key: '', label: 'New message', group: '', vars: [], content: '', embeds: [] }; drawEditor(); };
    function drawEditor() {
      if (!cur) { editor.hidden = true; return; }
      editor.hidden = false;
      const err = h('div', { class: 'err-text', role: 'alert' });
      const preview = h('div', { class: 'dc-preview' });
      const text = h('textarea', { rows: 5, maxlength: 2000, 'aria-label': 'Message text' }, cur.content);
      const blines = (cur.kind === 'premade' && d.brand_locked && (d.brand_lines || {})[cur.key]) || [];
      const bnote = blines.length ? h('p', { class: 'hint' }, '🔒 Rex branding is kept in this message (change it with Rex Ultra Bot Branding): ' + blines.map((x) => x.replace(/\*/g, '').slice(0, 60)).join(' · ')) : null;
      const name = h('input', { type: 'text', maxlength: 16, placeholder: 'rules', value: cur.key, disabled: !cur.isNew, 'aria-label': 'Message name' });
      const group = h('input', { type: 'text', maxlength: 30, placeholder: 'Group (optional)', value: cur.group || '', 'aria-label': 'Group' });
      const embBox = h('div', { class: 'stack' });
      const upd = () => {
        cur.content = text.value;
        preview.innerHTML = '<div class="dc-head"><b>Rex</b> <span class="badge">APP</span></div>' + (cur.content ? '<div>' + md(cur.content) + '</div>' : '') +
          cur.embeds.map((e) => '<div class="dc-emb" style="border-left-color:#' + (e.color || '2f8cff') + '">' + (e.title ? '<b>' + md(e.title) + '</b>' : '') + (e.description ? '<div>' + md(e.description) + '</div>' : '') +
            (e.image && /^https:/.test(e.image) ? '<img src="' + esc(e.image) + '" alt="" style="max-width:100%;border-radius:6px;margin-top:6px">' : '') + (e.footer ? '<div class="muted small">' + md(e.footer) + '</div>' : '') + '</div>').join('');
      };
      const drawEmb = () => {
        embBox.replaceChildren(...cur.embeds.map((e, i) => {
          const f = (k, ph, area) => { const el = h(area ? 'textarea' : 'input', area ? { rows: 3, placeholder: ph, maxlength: 4000, 'aria-label': ph } : { type: 'text', placeholder: ph, maxlength: k === 'footer' ? 2048 : k === 'title' ? 256 : 500, 'aria-label': ph }); el.value = e[k] || ''; el.addEventListener('input', () => { e[k] = el.value; upd(); });
            const lockedBy = cur.kind === 'premade' && d.brand_locked && (d.brand[cur.key] || []).some((x) => x[0] === i && x[1] === k);
            if (lockedBy) {      // Rex branding: part of Rex Ultra's Bot Branding, so the box is greyed out and keeps Rex's wording
              el.disabled = true; el.style.opacity = '.55'; el.style.cursor = 'not-allowed';
              return h('div', { class: 'stack', style: 'gap:2px' }, el, h('div', { class: 'muted small' }, '🔒 Rex branding · change it with Rex Ultra Bot Branding'));
            }
            return el; };
          return h('div', { class: 'well' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Embed ' + (i + 1)), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { cur.embeds.splice(i, 1); drawEmb(); upd(); } }, 'Remove')),
            f('title', 'Title'), f('description', 'Description', true), f('footer', 'Footer'), f('image', 'Image link (https)'), f('color', 'Colour like 2f8cff'));
        }));
      };
      const wrap = (a, b) => () => { const s0 = text.selectionStart, s1 = text.selectionEnd; text.setRangeText(a + text.value.slice(s0, s1) + b, s0, s1, 'end'); text.focus(); upd(); };
      const fmt = h('div', { class: 'row' }, [['B', '**', '**'], ['I', '*', '*'], ['U', '__', '__'], ['S', '~~', '~~'], ['Code', '`', '`'], ['Spoiler', '||', '||']].map(([l, a, b]) => h('button', { class: 'btn ghost sm', type: 'button', onclick: wrap(a, b) }, l)));
      const chips = h('div', { class: 'row', style: 'flex-wrap:wrap' }, (cur.vars || []).concat(d.custom.filter((c) => c.name !== cur.key).map((c) => c.name + '_msg')).map((v) => h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { text.setRangeText('{' + v + '}', text.selectionStart, text.selectionEnd, 'end'); text.focus(); upd(); } }, '{' + v + '}')));
      const save = h('button', { class: 'btn', type: 'button', disabled: !canAdmin, onclick: async () => {
        err.textContent = '';
        const body = cur.kind === 'premade' ? { key: cur.key, content: text.value, embeds: cur.embeds } : { name: name.value, group: group.value, content: text.value, embeds: cur.embeds };
        const call = () => api(base + (cur.kind === 'premade' ? '?kind=premade' : ''), { method: cur.isNew ? 'POST' : 'PUT', body });
        try { try { await call(); } catch (e) { if (e.code === 'verify_required' && await confirmIdentity(e.data || {})) await call(); else throw e; } toast('Saved.', 'good'); redo(); } catch (e) { err.textContent = e.message; }
      } }, 'Save message');
      const extra = [];
      if (cur.kind === 'premade' && d.over[cur.key]) extra.push(h('button', { class: 'btn ghost', type: 'button', disabled: !canAdmin, onclick: async () => {
        try { await api(base + '?kind=premade', { method: 'PUT', body: { key: cur.key, reset: true } }); toast('Back to the original.', 'good'); redo(); } catch (e) { err.textContent = e.message; } } }, 'Reset to original'));
      if (cur.kind === 'custom' && !cur.isNew) extra.push(h('button', { class: 'btn danger', type: 'button', disabled: !canAdmin, onclick: async () => {
        if (!(await rexDialog.confirm('Delete {' + cur.key + '_msg}?', 'Places that use it will get nothing.', 'Delete', true))) return;
        try { await api(base + '?name=' + encodeURIComponent(cur.key), { method: 'DELETE' }); toast('Deleted.', 'good'); redo(); } catch (e) { err.textContent = e.message; } } }, 'Delete'));
      text.addEventListener('input', upd);
      editor.replaceChildren(h('h3', {}, cur.isNew ? 'New message' : 'Editing ' + cur.label),
        h('div', { class: 'grid-2' }, h('div', { class: 'stack' },
          cur.kind === 'custom' ? h('div', { class: 'grid-2' }, h('label', {}, 'Name (makes {name_msg})', name), h('label', {}, 'Group', group)) : null,
          h('label', {}, 'Message text'), fmt, text, bnote, h('div', { class: 'muted small' }, 'Variables (tap to add):'), chips,
          h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Embeds'), h('button', { class: 'btn ghost sm', type: 'button', disabled: cur.embeds.length >= 5, onclick: () => { cur.embeds.push({ title: '', description: '', color: '', footer: '', image: '' }); drawEmb(); upd(); } }, '+ Add embed')), embBox,
          cur.kind === 'premade' ? h('p', { class: 'muted small' }, 'Built-in messages cannot be empty.') : null, err, h('div', { class: 'row' }, save, ...extra)),
          h('div', {}, h('b', {}, 'Preview'), preview)));
      drawEmb(); upd();
    }
    q.addEventListener('input', draw); draw();
    box.replaceChildren(h('div', { class: 'well' }, h('div', { class: 'row' }, h('h3', { class: 'grow', style: 'margin:0' }, 'All messages'),
      h('button', { class: 'btn', type: 'button', disabled: !canAdmin || d.custom.length >= d.max_custom, onclick: startNew }, 'New message')), q, list), editor);
    return box;
  }
  async function variablesSection() {
    const box = h('div', { class: 'stack' }, h('div', { class: 'skel', style: 'height:120px' }));
    const base = '/api/guilds/' + encodeURIComponent(gid) + '/variables';
    let d;
    try { d = await api(base); } catch (e) { box.replaceChildren(h('p', { class: 'muted' }, e.message)); return box; }
    const TL = { user: 'Per person', server: 'Per server', channel: 'Per channel' };
    const usage = (v) => v.type === 'server' ? '{' + v.name + '}' : v.type === 'user' ? '{' + v.name + '} or {' + v.name + '[user_id]}' : '{' + v.name + '} or {' + v.name + '[channel_id]}';
    const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied.', 'good'); } catch (e) { toast(t, 'good'); } };
    const redo = () => show(current, true);
    const name = h('input', { type: 'text', maxlength: 20, placeholder: 'coins', 'aria-label': 'Variable name' });
    const type = h('select', { 'aria-label': 'Type' }, Object.entries(TL).map(([k, l]) => h('option', { value: k }, l)));
    const group = h('input', { type: 'text', maxlength: 30, placeholder: 'Group (optional)', 'aria-label': 'Group' });
    const def = h('input', { type: 'text', maxlength: 500, placeholder: 'Starting value (optional)', 'aria-label': 'Starting value' });
    const err = h('div', { class: 'err-text', role: 'alert' });
    const full = d.limit && d.used >= d.limit;
    const make = h('button', { class: 'btn', type: 'button', disabled: !canAdmin || full, onclick: async () => {
      err.textContent = '';
      try { await api(base, { method: 'POST', body: { name: name.value, type: type.value, group: group.value, default: def.value } }); toast('Variable created.', 'good'); redo(); } catch (e) { err.textContent = e.message; }
    } }, 'Create variable');
    const mine = h('div', { class: 'well' },
      h('div', { class: 'row' }, h('h3', { class: 'grow', style: 'margin:0' }, 'Your variables'),
        h('span', { class: 'badge' }, d.used + ' / ' + (d.limit || 'unlimited') + ' used')),
      d.items.length ? null : h('p', { class: 'muted' }, 'No variables yet. Create one below, then use it like {coins} in any message, command or event.'));
    const groups = {};
    d.items.forEach((v) => { (groups[v.group || ''] = groups[v.group || ''] || []).push(v); });
    Object.keys(groups).sort().forEach((g) => {
      if (g) mine.append(h('div', { class: 'muted small', style: 'margin-top:10px' }, g));
      groups[g].forEach((v) => mine.append(h('div', { class: 'tr-item' },
        h('div', { class: 'grow' }, h('code', {}, '{' + v.name + '}'), ' ', h('span', { class: 'badge' }, TL[v.type]), h('div', { class: 'muted small' }, 'Use ' + usage(v) + (v.default ? '. Starts as "' + v.default + '"' : ''))),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => copy('{' + v.name + '}') }, 'Copy'),
        canAdmin ? h('button', { class: 'btn danger sm', type: 'button', 'aria-label': 'Delete ' + v.name, onclick: async () => {
          if (!(await rexDialog.confirm('Delete {' + v.name + '}?', 'Everything stored in it is erased. Places that use it will get an empty value.', 'Delete', true))) return;
          try { await api(base + '?name=' + encodeURIComponent(v.name), { method: 'DELETE' }); toast('Deleted.', 'good'); redo(); } catch (e) { toast(e.message, 'bad'); }
        } }, icon('trash', 15)) : null)));
    });
    const form = h('div', { class: 'well' }, h('h3', {}, 'New variable'),
      h('div', { class: 'grid-2' }, h('label', {}, 'Type', type), h('label', {}, 'Name', name), h('label', {}, 'Group', group), h('label', {}, 'Starting value', def)),
      full ? h('p', { class: 'muted small' }, 'This server is at its limit (' + d.limit + '). Higher plans allow more: 25 Premium, 100 Priority, unlimited Ultra.') : null,
      h('p', { class: 'muted small' }, 'Rex does not store sensitive data such as passwords, emails or IP addresses.'), err, make);
    const q = h('input', { type: 'search', placeholder: 'Search built-in variables', 'aria-label': 'Search built-in variables' });
    const list = h('div', { class: 'stack' });
    const draw = () => {
      const t = q.value.trim().toLowerCase();
      const cats = {};
      d.builtin.filter((b) => !t || b.name.toLowerCase().includes(t) || b.desc.toLowerCase().includes(t)).forEach((b) => { (cats[b.cat] = cats[b.cat] || []).push(b); });
      list.replaceChildren(...(Object.keys(cats).length ? Object.entries(cats).map(([c, arr]) => h('details', { open: !!t }, h('summary', {}, c + ' (' + arr.length + ')'),
        arr.map((b) => h('div', { class: 'tr-item' }, h('div', { class: 'grow' }, h('code', {}, '{' + b.name + '}'), h('div', { class: 'muted small' }, b.desc)),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => copy('{' + b.name + '}') }, 'Copy'))))) : [h('p', { class: 'muted' }, d.builtin.length ? 'Nothing matches.' : 'Built-in variables show up once Rex has connected.')]));
    };
    q.addEventListener('input', draw); draw();
    box.replaceChildren(mine, form, h('div', { class: 'well' }, h('h3', {}, 'Built-in variables'), h('p', { class: 'muted small' }, 'Always available and cannot be deleted. Add [user_id] to look at someone else, like {last_message[user_id]}.'), q, list));
    return box;
  }
  function ownerSection() {
    const info = ownerInfo || {};
    const out = h('div', { class: 'result-box', hidden: true });
    async function run(op, args, okText) {
      out.hidden = false; out.textContent = 'Sending to Rex...';
      try {
        const res = await api('/api/owner/op', { method: 'POST', body: { op, gid, args } });
        const r = await waitForResult(res.id);
        if (r.ok && r.done) {
          out.textContent = (r.out && r.out.url) ? 'Invite: ' + r.out.url : (r.notes && r.notes.join(', ')) || okText || 'Done.';
          if (r.out && r.out.url) { try { await navigator.clipboard.writeText(r.out.url); out.textContent += '  (copied)'; } catch (e) { /* ignore */ } }
          setTimeout(refresh, 800);
        } else out.textContent = Object.values(r.errors || {})[0] || 'That did not work.';
      } catch (e) { out.textContent = e.message; }
    }
    const days = h('select', { 'aria-label': 'Length' }, [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['0', 'Lifetime']].map(([v, l]) => h('option', { value: v }, l)));
    days.value = '30';
    const reason = h('input', { type: 'text', placeholder: 'Reason (shown to the server)', maxlength: 200 });
    const hide = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-checked': String(hideLog) });
    hide.addEventListener('click', () => { hideLog = !hideLog; hide.setAttribute('aria-checked', String(hideLog)); sessionStorage.setItem('rex-hide-log', hideLog ? '1' : '0'); });
    return h('div', { class: 'stack' },
      h('div', { class: 'well' }, h('h3', {}, 'Server info'), h('table', { class: 'tbl' }, h('tbody', {},
        h('tr', {}, h('td', {}, 'Server owner'), h('td', {}, (info.owner_name || 'Unknown') + (info.owner_id ? '  (' + info.owner_id + ')' : ''))),
        h('tr', {}, h('td', {}, 'Server ID'), h('td', {}, h('code', {}, gid))),
        h('tr', {}, h('td', {}, 'Members'), h('td', {}, fmtNum(guild.member_count))),
        h('tr', {}, h('td', {}, 'Created'), h('td', {}, fmtDate(info.created))),
        h('tr', {}, h('td', {}, 'Blacklisted'), h('td', {}, info.blacklisted ? h('span', { class: 'badge bad' }, 'Yes') : 'No')))),
        h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => run('invite', {}, 'Invite created.') }, icon('link', 15), ' Create a one-use invite'))),
      h('div', { class: 'frame' }, h('h3', {}, 'Give or remove a tier'), h('p', { class: 'muted small' }, 'No code needed and nothing is written to the server activity log. This is recorded in the owner audit log.'),
        h('div', { class: 'row-2' }, h('div', {}, h('label', { class: 'lbl' }, 'Length'), days)),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:14px' },
          ['premium', 'priority', 'ultra'].map((t) => h('button', { class: 'btn sm', type: 'button', onclick: () => run('tier', { tier: t, days: parseInt(days.value, 10) }, TIER_LABEL[t] + ' granted.') }, 'Give ' + TIER_LABEL[t])),
          ['premium', 'priority', 'ultra'].map((t) => h('button', { class: 'btn ghost sm', type: 'button', onclick: () => run('tier', { tier: t, remove: true }, TIER_LABEL[t] + ' removed.') }, 'Remove ' + TIER_LABEL[t])))),
      h('div', { class: 'slab', style: 'border-left-color:var(--bad)' }, h('h3', {}, 'Blacklist'), h('p', { class: 'muted small' }, 'Rex leaves the server and leaves again if it is re-added.'),
        reason, h('div', { style: 'display:flex;gap:8px;margin-top:10px' },
          info.blacklisted ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => run('blacklist', { remove: true }, 'Removed from the blacklist.') }, 'Remove from blacklist')
            : h('button', { class: 'btn danger sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Blacklist this server?', 'Rex will leave and cannot be added back.', 'Blacklist and leave', true)) run('blacklist', { reason: reason.value }, 'Blacklisted.'); } }, 'Blacklist and leave'))),
      h('div', { class: 'well' }, h('div', { style: 'display:flex;gap:14px;align-items:center' }, hide, h('div', {}, h('b', {}, 'Hide my setting changes from the activity log'), h('div', { class: 'muted small' }, 'Applies to changes you save on this page while in owner mode.')))),
      out);
  }

  /* ---------------------------------------------------------------- shell */
  const SECTION_ICON = { wave: 'wave', scroll: 'scroll', ticket: 'ticket', star: 'star', dice: 'dice', check: 'check', shield: 'shield', badge: 'badge', chart: 'chart', bolt: 'bolt', crown: 'crown', paint: 'paint' };
  const pseudo = [{ id: 'overview', name: 'Overview', icon: 'dash' }, { id: 'premium', name: 'Tiers', icon: 'premium' }, { id: 'transcripts', name: 'Transcripts', icon: 'scroll' }, { id: 'variables', name: 'Variables', icon: 'code' }, { id: 'messages', name: 'Messages', icon: 'scroll' }, { id: 'modules', name: 'Modules', icon: 'star' }, { id: 'invites', name: 'Invites', icon: 'users' }];
  const allIds = () => secs().map((s) => s.id).concat(pseudo.map((p) => p.id), ownerMode ? ['owner'] : []);
  let current = (location.hash || '').slice(1);
  if (!allIds().includes(current)) current = 'overview';

  const STUDIO = document.body.classList.contains('page-studio');
  const SKIND = new URLSearchParams(location.search).get('kind') === 'events' ? 'events' : 'commands';
  const FOCUS = new URLSearchParams(location.search).get('focus');
  if (FOCUS) document.body.classList.add('focus-mode');
  const head = h('div', { class: 'srv-head' });
  const side = h('nav', { class: 'srv-bar', 'aria-label': 'Sections' });
  const main = h('div', { class: 'srv-main' });
  const consoleHost = h('div', { class: 'console' });
  let consoleOpen = false;

  function drawHead() {
    const tiers = ['premium', 'priority', 'ultra'].filter((t) => guild.tiers[t] && guild.tiers[t].active);
    head.replaceChildren(h('div', { class: 'wrap in' },
      guildIcon(guild, true),
      h('div', { style: 'min-width:0' }, h('h1', {}, guild.name), h('div', { class: 'meta' }, tiers.length ? tiers.map(tierBadge) : tierBadge('free'), h('span', { class: 'muted small' }, fmtNum(guild.member_count) + ' members'),
        ownerOverride ? h('span', { class: 'badge warn' }, 'Owner access') : null)),
      consoleHost));
    drawConsole();
  }
  function builderLauncher(sec) {
    const locked = sec.tier !== 'free' && !tierOn(sec.tier);
    return h('div', { class: 'well launch' }, h('h3', {}, sec.id === 'commands' ? 'Command Studio' : 'Event Studio'),
      h('p', { class: 'muted' }, 'The Studio is a big canvas with room to move blocks anywhere, zoom, and use lots more blocks. Everything you build is saved to this server.'),
      locked ? h('p', { class: 'muted small' }, 'Needs ' + TIER_LABEL[sec.tier] + ' on this server.') : null,
      h('a', { class: 'btn', href: '/studio?id=' + encodeURIComponent(gid) + '&kind=' + sec.id }, 'Open the Studio'));
  }
  const GROUPS = [
    ['Getting started', ['overview', 'quicksetup', 'modules', 'welcome', 'verification']],
    ['Moderation & security', ['protection', 'appeals', 'staff', 'guardian', 'aimod', 'ultra']],
    ['Logs & reports', ['logs', 'transcripts']],
    ['Support', ['tickets', 'modapps']],
    ['Community', ['levels', 'community', 'invites', 'music', 'alerts', 'roblox']],
    ['Customise', ['commands', 'events', 'messages', 'branding']],
    ['Plan & data', ['variables', 'analytics', 'premium', 'owner']],
  ];
  let openMenu = null;
  const bar = h('div', { class: 'bar-row' });
  const menuHost = h('div', { class: 'bar-menu', hidden: true });
  /* A module that is off is kept out of the top bar and listed in the Modules tab instead. */
  const MODULE_ON = {
    welcome: (d) => !!d.welcome_channel, logs: (d) => !!(d.modlog || d.serverlog), tickets: (d) => !!d.ticket_category, modapps: (d) => !!d.mod_applications_enabled,
    appeals: (d) => !!d.appeals_enabled, levels: (d) => !!d.levels_enabled, community: (d) => !!(d.economy_enabled || d.games_enabled || d.invite_tracker),
    alerts: (d) => !!d.alerts_channel, verification: (d) => !!d.verification_channel, protection: (d) => !!(d.anti_spam || d.anti_link),
    guardian: (d) => !!(d.guard_raid || d.guard_betray), aimod: (d) => !!(d['ai_automod.enabled'] || d['ai_rules.enabled']), analytics: (d) => !!d.stats_channel, roblox: (d) => !!(d.roblox_levelup_stat || d.roblox_levelup_amount || d.roblox_verify_amount),
  };
  const modOn = (id) => !MODULE_ON[id] || MODULE_ON[id](draft);
  const modLocked = (sec) => sec.tier !== 'free' && !tierOn(sec.tier);
  function entries() {
    const byId = Object.fromEntries(secs().map((x) => [x.id, x]));
    const pse = { overview: ['Overview', 'dash'], premium: ['Tiers', 'premium'], transcripts: ['Transcripts', 'scroll'], variables: ['Variables', 'code'], messages: ['Messages', 'scroll'], modules: ['Modules', 'star'], invites: ['Invites', 'users'], owner: ['Owner', 'key'] };
    const placed = new Set();
    const mkEntry = (id) => {
      placed.add(id);
      if (byId[id] && MODULE_ON[id] && id !== current && (modLocked(byId[id]) || !modOn(id))) return null;
      if (byId[id]) return { id, name: byId[id].name, ic: SECTION_ICON[byId[id].icon], lock: byId[id].tier !== 'free' && !tierOn(byId[id].tier) ? byId[id].tier : '' };
      if (pse[id] && (id !== 'owner' || ownerMode)) return { id, name: pse[id][0], ic: pse[id][1], lock: '' };
      return null;
    };
    const groups = GROUPS.map(([name, ids]) => ({ name, items: ids.map(mkEntry).filter(Boolean) }));
    const rest = secs().filter((x) => !placed.has(x.id)).map((x) => mkEntry(x.id)).filter(Boolean);
    if (rest.length) { const g = groups.find((x) => x.name === 'Plan & data'); g.items.push(...rest); }
    return groups.filter((g) => g.items.length);
  }
  function closeMenu() { openMenu = null; menuHost.hidden = true; menuHost.replaceChildren(); bar.querySelectorAll('[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }
  function placeMenu(btn) {
    const nav = side.getBoundingClientRect(), r = btn.getBoundingClientRect();
    menuHost.style.left = Math.max(0, Math.min(r.left - nav.left, nav.width - Math.min(280, nav.width))) + 'px';
  }
  function openGroup(name, btn, items, search) {
    if (openMenu === name) return closeMenu();
    closeMenu(); openMenu = name; btn.setAttribute('aria-expanded', 'true'); menuHost.hidden = false; placeMenu(btn);
    const link = (e) => h('a', { href: '#' + e.id, class: current === e.id ? 'cur' : '', onclick: (ev) => { ev.preventDefault(); closeMenu(); go(e.id); } }, icon(e.ic || 'star'), e.name, e.lock ? h('span', { class: 'badge tier-' + e.lock + ' tag' }, TIER_LABEL[e.lock]) : null);
    if (!search) return menuHost.replaceChildren(...items.map(link));
    const q = h('input', { type: 'search', placeholder: 'Type a module name', 'aria-label': 'Jump to a module', autocomplete: 'off' });
    const list = h('div', { class: 'bar-list' });
    const fill = () => { const t = q.value.trim().toLowerCase(); const hit = items.filter((e) => !t || e.name.toLowerCase().includes(t)); list.replaceChildren(...(hit.length ? hit.map(link) : [h('p', { class: 'muted small', style: 'padding:8px 10px' }, 'No module matches.')])); return hit; };
    q.addEventListener('input', fill); q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const hit = fill(); if (hit[0]) { closeMenu(); go(hit[0].id); } } });
    menuHost.replaceChildren(q, list); fill(); setTimeout(() => q.focus(), 0);
  }
  function drawSide() {
    const groups = entries();
    const all = groups.flatMap((g) => g.items);
    bar.replaceChildren(...groups.map((g) => {
      const here = g.items.some((e) => e.id === current);
      const btn = h('button', { type: 'button', class: 'g' + (here ? ' on' : ''), 'aria-haspopup': 'true', 'aria-expanded': 'false' }, g.name, h('span', { class: 'chev', 'aria-hidden': 'true' }));
      btn.addEventListener('click', (e) => { e.stopPropagation(); openGroup(g.name, btn, g.items); });
      return btn;
    }));
    const jb = h('button', { type: 'button', class: 'g jump', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, icon('search', 14), ' Jump to');
    jb.addEventListener('click', (e) => { e.stopPropagation(); openGroup('_jump', jb, all, true); });
    side.replaceChildren(bar, menuHost);
    bar.append(jb);
    const act = bar.querySelector('.g.on'); if (act && act.scrollIntoView) { try { bar.scrollLeft = Math.max(0, act.offsetLeft - 16); } catch (e) { /* ignore */ } }
  }
  document.addEventListener('click', (e) => { if (openMenu && !side.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openMenu) closeMenu(); });
  function go(id) { current = id; history.replaceState(null, '', '#' + id); drawSide(); show(id); window.scrollTo(0, 0); }

  let studioBuilt = false;
  /* Overview: widget grid built from the bot's activity numbers (see overview.js). Refreshes quietly while it is open. */
  let ovTimer = null;
  function stopOverview() { if (ovTimer) { clearInterval(ovTimer); ovTimer = null; } }
  async function showOverview() {
    stopOverview();
    main.replaceChildren(...banners(), h('div', { class: 'skel', style: 'height:260px' }));
    let res = { data: null, layout: null, transcripts: 0 };
    try { res = await api('/api/guilds/' + encodeURIComponent(gid) + '/overview'); } catch (e) { /* the grid still draws from what the page already knows */ }
    if (current !== 'overview') return;
    const node = rexOverview.mount({ gid, guild, draft, api, go: (to) => { if (allIds().includes(to)) go(to); else toast('That page is not part of this server\u2019s plan.', 'bad'); }, canAdmin, rec: res.data, layout: res.layout, transcripts: res.transcripts });
    main.replaceChildren(...banners(), node);
    ovTimer = setInterval(async () => {
      if (current !== 'overview' || document.hidden || !node.isConnected) return;
      try { const r = await api('/api/guilds/' + encodeURIComponent(gid) + '/overview'); node.update(r.data, r.transcripts); } catch (e) { /* try again next time */ }
    }, 60000);
    refreshBar();
  }
  async function show(id, quiet) {
    if (STUDIO) {
      const sec0 = schema.sections.find((s) => s.id === SKIND);
      if (!sec0 || !sec0.settings[0] || sec0.settings[0].type !== 'builder') { main.replaceChildren(h('p', { class: 'muted' }, 'This builder is not available on this server yet.')); return; }
      if (!tierOn(sec0.tier)) { main.replaceChildren(h('div', { class: 'tier-lock' }, h('span', {}, 'The Studio needs ' + TIER_LABEL[sec0.tier] + ' on this server.'), h('a', { href: '/premium#' + sec0.tier }, 'See what is included'))); return; }
      if (!studioBuilt) { studioBuilt = true; main.replaceChildren(h('div', { class: 'err-text studio-err', id: 'studio-err', role: 'alert' }), rexBuilder.mount({ spec: sec0.settings[0], draft, set, guild, errors, studio: true, locked: !!lockReason(sec0.settings[0]), unlimited: tierOn('ultra') || tierOn('priority') })); }
      const er = document.getElementById('studio-err'); if (er) er.textContent = errors[SKIND] || '';
      refreshBar(); return;
    }
    const sec = secs().find((s) => s.id === id);
    const pse = pseudo.find((p) => p.id === id);
    const name = sec ? sec.name : pse ? pse.name : 'Owner';
    const desc = sec ? sec.description : id === 'premium' ? 'See which tiers this server has and redeem a code.' : id === 'transcripts' ? 'Ticket transcripts saved as web pages.' : id === 'modules' ? 'Turn on what you need. Modules that are off live here instead of the top bar.' : id === 'messages' ? 'Every message Rex sends, in one place. Edit them, add embeds and use variables.' : id === 'variables' ? 'Store data and use it anywhere with {name}. An empty variable is replaced with nothing.' : 'Rex owner controls for this server.';
    if (id === 'overview') { await showOverview(); return; }
    stopOverview();
    const frame = [...banners(),
      h('div', { class: 'sec-head' }, h('h2', {}, name), sec && sec.tier !== 'free' && !tierOn(sec.tier) ? tierBadge(sec.tier) : null),
      h('p', { class: 'sec-desc' }, desc)];
    main.replaceChildren(...frame, h('div', { id: 'sec-body' }));
    const body = document.getElementById('sec-body');
    if (sec && (id === 'commands' || id === 'events') && !FOCUS) body.append(builderLauncher(sec));
    else if (sec) { try { body.append(settingsSection(sec)); } catch (e) { console.error(e); body.append(h('div', { class: 'tier-lock' }, 'This section could not load (' + (e && e.message || 'error') + '). Reload the page to try again.')); } }
    if (sec && id === 'branding' && tierOn('ultra')) body.append(await webhooksPanel());
    else if (id === 'premium') body.append(premiumSection());
    else if (id === 'transcripts') body.append(await transcriptsSection());
    else if (id === 'variables') body.append(await variablesSection());
    else if (id === 'messages') body.append(await messagesSection());
    else if (id === 'modules') body.append(modulesSection());
    else if (id === 'invites') body.append(await invitesSection());
    else if (id === 'owner' && ownerMode) body.append(ownerSection());
    refreshBar();
  }
  function banners() {
    const out = [];
    if (!botOnline) out.push(h('div', { class: 'banner warn' }, h('b', {}, 'Rex looks offline.'), h('span', { class: 'muted' }, 'You can still save. Changes wait and apply when the bot is back.')));
    if (pending.length) out.push(h('div', { class: 'banner', role: 'status' }, h('span', { class: 'spin' }), h('span', {}, 'Waiting for Rex to apply: ' + [...new Set(pending.flatMap((p) => p.keys || []))].map((k) => labelOf[k] || k).slice(0, 6).join(', '))));
    return out;
  }

  /* ---------------------------------------------------------------- activity console */
  function entryNode(r) {
    const redeemed = r.applied && r.applied._redeem;
    const keys = Object.keys(r.applied || {}).filter((k) => !k.startsWith('_'));
    const errs = Object.entries(r.errors || {});
    const isUndo = !!(r.undo_of && r.undo_of.length);
    const canUndoEntry = canUndo && !r.undone && !isUndo && keys.length && r.before && keys.some((k) => k in r.before);
    return h('div', { class: 'entry' + (r.undone ? ' undone' : '') },
      h('div', { class: 'top' }, h('b', {}, r.by || 'Someone'),
        h('span', {}, redeemed ? 'redeemed a ' + TIER_LABEL[redeemed] + ' code' : isUndo ? 'undid earlier changes' : keys.length ? 'changed ' + keys.length + (keys.length === 1 ? ' setting' : ' settings') : errs.length ? 'tried to change settings' : 'made a change'),
        r.undone ? h('span', { class: 'badge' }, 'Undone') : null, h('span', { class: 'when' }, timeAgo(r.t))),
      keys.length ? h('div', { class: 'chg' }, keys.map((k) => h('div', {}, h('span', { class: 'k' }, (labelOf[k] || k) + ': '),
        r.before && k in r.before ? [h('span', { class: 'from' }, fmtVal(k, r.before[k])), h('span', { class: 'arrow' }, '->')] : null,
        h('span', { class: 'to' }, fmtVal(k, r.applied[k]))))) : null,
      errs.map(([k, m]) => h('div', { class: 'err' }, (labelOf[k] || k) + ': ' + m)),
      (r.notes || []).map((n) => h('div', { class: 'muted small' }, n)),
      canUndoEntry || (canUndo && r.byid && !r.undone && !isUndo && keys.length) ? h('div', { class: 'acts' },
        canUndoEntry ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => undo({ id: r.id }) }, icon('undo', 14), ' Undo this') : null,
        r.byid ? h('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { if (await rexDialog.confirm('Undo everything from ' + (r.by || 'this person') + '?', 'Only things that have not been changed again since.', 'Undo it all', true)) undo({ user: r.byid }); } }, 'Undo everything from ' + (r.by || 'this person')) : null) : null);
  }
  function drawConsole() {
    const last = results[0];
    const lastText = pending.length ? 'Applying ' + pending.length + ' change' + (pending.length === 1 ? '' : 's') + '...'
      : last ? (last.by || 'Someone') + ' ' + (last.applied && last.applied._redeem ? 'redeemed a code' : 'changed ' + (Object.keys(last.applied || {}).filter((k) => !k.startsWith('_')).map((k) => labelOf[k] || k)[0] || 'settings')) + ' - ' + timeAgo(last.t) : 'No changes yet';
    const bar = h('button', { class: 'console-bar', type: 'button', 'aria-expanded': String(consoleOpen), onclick: () => { consoleOpen = !consoleOpen; drawConsole(); } },
      h('span', { class: 'led ' + (pending.length ? 'wait' : botOnline ? 'live' : '') }), h('span', { class: 'lbl' }, 'Activity'), h('span', { class: 'last' }, lastText));
    consoleHost.replaceChildren(bar);
    if (consoleOpen) {
      const log = h('div', { class: 'console-log' }, results.length ? results.map(entryNode) : h('p', { class: 'muted center', style: 'padding:30px' }, 'Nothing has been changed from the website yet.'));
      consoleHost.append(h('div', { class: 'console-body', role: 'region', 'aria-label': 'Activity log' },
        h('div', { class: 'console-top' }, icon('logs', 16), 'Activity log', h('span', { class: 'grow' }), h('span', { class: 'muted small' }, canUndo ? 'You can undo changes' : 'Only the server owner can undo'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { consoleOpen = false; drawConsole(); } }, icon('close', 14))), log));
    }
  }
  async function undo(body) {
    try {
      await api('/api/guilds/' + encodeURIComponent(gid) + '/undo', { method: 'POST', body });
      toast('Undo sent to Rex.', 'good');
      pending = pending.concat([{ id: 'undo', keys: [] }]);
      drawConsole(); startPolling();
    } catch (e) { toast(e.code === 'nothing_to_undo' ? 'Nothing to undo. Those settings were changed again since.' : e.message, 'bad'); }
  }
  document.addEventListener('mousedown', (e) => { if (consoleOpen && !consoleHost.contains(e.target)) { consoleOpen = false; drawConsole(); } });

  /* ---------------------------------------------------------------- save bar + sync */
  const savebar = h('div', { class: 'savebar', role: 'region', 'aria-label': 'Unsaved changes' },
    h('span', { id: 'savecount' }, ''),
    h('button', { class: 'btn ghost sm', type: 'button', id: 'discard' }, 'Discard'), h('button', { class: 'btn sm', type: 'button', id: 'save' }, 'Save changes'));
  let flashTimer = null;
  function flashBar(text, kind, ms) {
    clearTimeout(flashTimer); savebar.dataset.state = kind; savebar.querySelector('#savecount').textContent = text; savebar.classList.add('show');
    if (ms) flashTimer = setTimeout(() => { if (!dirtyKeys().length) savebar.classList.remove('show'); setTimeout(() => { if (savebar.dataset.state === kind) { delete savebar.dataset.state; refreshBar(); } }, 380); }, ms);
  }
  function refreshBar() {
    if (savebar.dataset.state) return;
    const n = dirtyKeys().length;
    savebar.querySelector('#savecount').textContent = n + (n === 1 ? ' unsaved change' : ' unsaved changes');
    savebar.classList.toggle('show', n > 0);
  }
  /* What the person saved is kept until Rex's snapshot catches up, and a rejected save puts their work back (never wipes it). */
  const sent = {};
  function adopt(server, inFlight) {
    Object.keys(server).forEach((k) => {
      if (inFlight.has(k)) return;
      const s0 = sent[k];
      if (s0) {
        if (!eq(server[k], s0.before) || Date.now() - s0.t > 120000) delete sent[k];
        else return;      // the snapshot still shows the old value: don't let it overwrite what was just saved
      }
      if (eq(draft[k], original[k])) draft[k] = server[k];
      original[k] = server[k];
      try { window.dispatchEvent(new CustomEvent('rex-sync', { detail: { key: k } })); } catch (e) { /* ignore */ }
    });
  }
  function restoreRejected(res) {
    const errs = (res && res.errors) || {};
    Object.keys(errs).forEach((k) => {
      const s0 = sent[k]; if (!s0) return;
      draft[k] = s0.val; original[k] = s0.before; errors[k] = String(errs[k]); delete sent[k];
    });
  }
  let polling = null;
  async function refresh() {
    try {
      const d = await api('/api/guilds/' + encodeURIComponent(gid));
      Object.assign(guild, d.guild); ownerInfo = d.owner_info || ownerInfo; botOnline = d.bot_online;
      pending = d.pending || []; results = d.results || results;
      const server = d.values || {};
      const inFlight = new Set(pending.flatMap((p) => p.keys || []));
      adopt(server, inFlight);
      drawHead(); show(current, true);
    } catch (e) { /* next tick */ }
  }
  async function poll() {
    try {
      const d = await api('/api/guilds/' + encodeURIComponent(gid) + '?lite=1');
      const had = pending.length;
      pending = d.pending || []; results = d.results || results;
      const server = d.values || {};
      const inFlight = new Set(pending.flatMap((p) => p.keys || []));
      if (had && !pending.length) restoreRejected(results[0]);
      adopt(server, inFlight);
      if (had && !pending.length) {
        const first = results[0];
        if (first && Object.keys(first.errors || {}).length) toast('Rex rejected part of that change. Open the activity log.', 'bad'); else flashBar('Saved and applied', 'done', 2600);
      }
      const y = window.scrollY; drawConsole(); if (had !== pending.length) { show(current, true); window.scrollTo(0, y); }
    } catch (e) { /* retry */ }
    if (!pending.length) { clearInterval(polling); polling = null; }
  }
  function startPolling() { if (!polling) polling = setInterval(poll, 1000); }
  setInterval(() => { if (!document.hidden && !polling && !consoleOpen) poll().catch(() => {}); }, 45000);

  savebar.querySelector('#discard').addEventListener('click', () => { draft = Object.assign({}, original); errors = {}; show(current, true); });
  savebar.querySelector('#save').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget, changes = {};
    dirtyKeys().forEach((k) => { changes[k] = draft[k]; });
    if (!Object.keys(changes).length) return;
    if (changes.modlog) {
      const ch = guild.channels.find((c) => c.id === changes.modlog);
      if (ch && ch.public && !(await rexDialog.confirm('This channel is public', '#' + ch.name + ' can be seen by @everyone. The mod log contains moderation actions, ticket and application details. Everyone in the server could read them. Use it anyway?', 'Yes, use it', true))) return;
    }
    btn.disabled = true; flashBar('Saving...', 'saving');
    /* sensitive settings need a code that Rex emails to the person */
    try {
      let res; const put = () => api('/api/guilds/' + encodeURIComponent(gid) + '/settings', { method: 'PUT', body: { changes, silent: ownerMode && hideLog } });
      try { res = await put(); } catch (e) { if (e.code === 'verify_required' && await confirmIdentity(e.data || {})) res = await put(); else throw e; }
      if (res.queued) {
        pending = pending.concat([{ id: res.id, keys: res.keys }]);
        Object.keys(changes).forEach((k) => { sent[k] = { val: JSON.parse(JSON.stringify(changes[k])), before: JSON.parse(JSON.stringify(original[k] === undefined ? null : original[k])), t: Date.now() }; original[k] = changes[k]; });
        flashBar('Sent to Rex. Applying...', 'saving'); startPolling();
      }
      show(current, true); drawConsole();
    } catch (e) {
      if (e.code === 'invalid_value') {
        errors = (e.data && e.data.errors) || {};
        const firstSec = schema.sections.find((s) => s.settings.some((x) => errors[x.key]));
        if (firstSec && firstSec.id !== current) go(firstSec.id); else show(current, true);
        toast('Some values were rejected. Check the highlighted settings.', 'bad');
      } else toast(e.message, 'bad');
    } finally { btn.disabled = false; if (savebar.dataset.state === 'saving' && !pending.length) { delete savebar.dataset.state; refreshBar(); } }
  });
  window.addEventListener('beforeunload', (e) => { if (dirtyKeys().length) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------------------------------------------------------------- condensing header */
  let cond = false;
  const onScroll = () => {
    const y = window.scrollY;
    if (!cond && y > 48) cond = true; else if (cond && y < 10) cond = false; else return;
    head.classList.toggle('condensed', cond); document.body.classList.toggle('cond', cond);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  let wasNarrow = innerWidth <= 960; window.addEventListener('resize', () => { const n = innerWidth <= 960; if (n !== wasNarrow) { wasNarrow = n; drawSide(); } });
  window.addEventListener('hashchange', () => { const id = (location.hash || '').slice(1); if (allIds().includes(id) && id !== current) { current = id; drawSide(); show(id); } });

  const studioBar = STUDIO ? h('div', { class: 'studio-top' }, h('a', { class: 'btn ghost sm', href: '/server?id=' + encodeURIComponent(gid) + '#' + SKIND }, '< ' + guild.name),
    h('h1', {}, SKIND === 'events' ? 'Event builder' : 'Command builder')) : null;
  const backBar = FOCUS ? h('div', { class: 'wrap focus-bar' }, h('a', { class: 'btn ghost sm', href: '/server?id=' + encodeURIComponent(gid) + '#' + FOCUS }, '< Back to ' + guild.name), h('b', {}, FOCUS === 'commands' ? 'Custom commands' : 'Events')) : null;
  if (STUDIO) { current = SKIND; app.replaceChildren(h('div', { class: 'srv-spacer' }), h('div', { class: 'studio-wrap' }, studioBar, main)); document.body.append(savebar); show(SKIND); if (pending.length) startPolling(); return; }
  app.replaceChildren(FOCUS ? h('div', { class: 'srv-spacer' }) : h('div', { class: 'srv-spacer' }), backBar, h('div', { class: 'srv-layout' }, side, main));
  document.body.append(head, savebar);
  drawHead(); drawSide(); show(current);
  if (pending.length) startPolling();
})();
