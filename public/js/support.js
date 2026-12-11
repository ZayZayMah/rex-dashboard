'use strict';
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('support');
  if (REX.blocked) return;
  const na = () => app.replaceChildren(stateScreen('Not available yet', 'This page isn\'t open to everyone yet.', h('a', { class: 'btn ghost', href: '/' }, 'Home')));
  // While in testing only owners and allowed testers can open this page (everyone else, logged in or not, just sees "not available").
  if (!me) { if (REX.site && REX.site.beta && REX.site.beta.support) return app.replaceChildren(stateScreen('Log in first', 'Support chat needs a Discord login so we know who to reply to.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')),
    h('section', { class: 'seo-static' }, h('h1', {}, 'Rex support'), h('p', {}, 'Get help with the Rex Discord bot: chat with the support helper, open a ticket or report a bug. You do not need to be in the support server, so it works even if you were banned or locked out.'),
      h('p', {}, h('a', { href: '/docs/troubleshooting' }, 'Troubleshooting guide'), ' · ', h('a', { href: '/docs/faq' }, 'FAQ'), ' · ', h('a', { href: '/commands' }, 'Commands')))); return na(); }
  if (!me.beta || !me.beta.support) return na();

  const theme = () => document.documentElement.getAttribute('data-theme') || 'normal';
  const safeHref = (u) => (/^(\/[^\/\s]|https:\/\/)/.test(u) ? u : null);
  const md = (t) => {
    const f = document.createDocumentFragment();
    String(t).split(/(\[[^\]]+\]\([^)\s]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/).forEach((p) => {
      let m;
      if ((m = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p))) { const u = safeHref(m[2]); if (u) { const a = h('a', { href: u, class: 'sup-link' }, m[1]); if (/^https:/.test(u)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } f.append(a); } else f.append(m[1]); }
      else if (/^\*\*.+\*\*$/.test(p)) f.append(h('b', {}, p.slice(2, -2)));
      else if (/^`.+`$/.test(p)) f.append(h('code', {}, p.slice(1, -1)));
      else if (/^\*[^*]+\*$/.test(p)) f.append(h('i', {}, p.slice(1, -1)));
      else f.append(p);
    });
    return f;
  };
  const LOGO = '/img/rex-logo.png';
  const avatar = (m) => {
    if (m.f === 'u') return me.user.avatar_url ? h('img', { class: 'av', src: me.user.avatar_url, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'av' }, (me.user.name || '?')[0].toUpperCase());
    if (m.f === 's') return h('div', { class: 'av staff' }, 'R');
    return h('img', { class: 'av rex', src: LOGO, alt: '' });
  };

  let types = {}, current = null, timer = null, max = 3;
  const root = h('div', { class: 'wrap sup' });
  app.replaceChildren(root);
  const pillClass = (c) => (c.status === 'closed' ? 'off' : 'on');

  async function home() {
    clearInterval(timer); current = null;
    let d;
    try { d = await api('/api/support'); } catch (e) { return root.replaceChildren(stateScreen('Could not load', e.message)); }
    types = d.types; max = d.max || 3;
    const icons = { help: '💬', bug: '🐛', premium: '💎', appeal: '🔨', feedback: '💡' };
    const full = d.convs.length >= max;
    root.replaceChildren(h('div', { class: 'page-head' }, h('h1', {}, 'Support'), h('p', { class: 'muted' }, 'What do you need help with?')),
      d.can_ai ? aiToggle(d.ai_only) : null,
      d.can_ai ? lenPick(d.length) : null,
      d.cooldown ? h('div', { class: 'notice' }, 'Support chat is paused for you for about ' + (d.cooldown > 5400 ? Math.ceil(d.cooldown / 3600) + ' hour(s)' : Math.ceil(d.cooldown / 60) + ' minute(s)') + '.') : null,
      full ? h('div', { class: 'notice' }, 'You have ' + max + ' chats. Close or delete one below before starting another.') : null,
      h('div', { class: 'sup-types' }, Object.entries(d.types).filter(([k]) => k !== 'feedback').map(([k, name]) => h('button', { class: 'sup-type', type: 'button', disabled: !!d.cooldown || full, onclick: () => start(k) }, h('span', { class: 'ic' }, icons[k] || '💬'), h('b', {}, name)))),
      h('div', { class: 'frame', style: 'display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:14px' }, h('span', { class: 'ic', style: 'font-size:28px' }, '💡'), h('div', { style: 'flex:1;min-width:200px' }, h('b', {}, 'Feedback'), h('p', { class: 'muted small', style: 'margin:4px 0 0' }, 'Ideas and suggestions.')), h('button', { class: 'btn', type: 'button', disabled: !!d.cooldown, onclick: () => start('feedback') }, d.feedback ? 'Open feedback chat' : 'Start feedback chat')),
      d.convs.length ? h('div', { class: 'frame' }, h('h3', {}, 'Your chats'), h('div', { class: 'sup-list' }, d.convs.map((c) => h('button', { type: 'button', class: 'sup-row', onclick: () => openConv(c.id) }, h('b', {}, d.types[c.type] || 'Help'), h('span', { class: 'pill ' + pillClass(c) }, c.label), h('small', { class: 'muted' }, timeAgo(c.updated)))))) : null);
  }
  // Owner mode only, and only for that owner: send every text message to the AI instead of waiting for the premade replies to slip up.
  function aiToggle(on) {
    const b = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-checked': String(!!on), 'aria-label': 'Use AI only for my support replies' });
    b.addEventListener('click', async () => {
      const next = b.getAttribute('aria-checked') !== 'true';
      b.disabled = true;
      try { const r = await api('/api/support/aimode', { method: 'POST', body: { on: next } }); b.setAttribute('aria-checked', String(!!r.ai_only)); toast(r.ai_only ? 'AI-only replies on (just for you)' : 'Back to premade replies', 'good'); } catch (e) { toast(e.message, 'bad'); }
      b.disabled = false;
    });
    return h('div', { class: 'frame', style: 'display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:14px' }, h('div', { style: 'flex:1;min-width:200px' }, h('b', {}, 'Owner: AI-only replies'),
      h('p', { class: 'muted small', style: 'margin:4px 0 0' }, 'Typed messages go to the AI.')), b);
  }
  function lenPick(cur) {
    const row = h('div', { class: 'chips' });
    const paint = (v) => row.replaceChildren(...[['short', 'Short'], ['normal', 'Normal'], ['detailed', 'Detailed']].map(([k, l]) => h('button', { type: 'button', class: 'chip' + (k === v ? ' on' : ''), 'aria-pressed': String(k === v), onclick: async () => { try { const r = await api('/api/support/length', { method: 'POST', body: { length: k } }); paint(r.length); toast('Reply length: ' + l, 'good'); } catch (e) { toast(e.message, 'bad'); } } }, l)));
    paint(cur || 'normal');
    return h('div', { class: 'frame', style: 'margin-bottom:14px' }, h('b', {}, 'Owner: reply length'), row);
  }
  async function start(type) { try { show(await api('/api/support/new', { method: 'POST', body: { type, theme: theme() } })); } catch (e) { toast(e.message, 'bad'); } }
  async function openConv(id) { try { show(await api('/api/support/' + id)); } catch (e) { toast(e.message, 'bad'); } }

  function show(c) {
    current = c; clearInterval(timer);
    const log = h('div', { class: 'chat-log', 'aria-live': 'polite' });
    const input = h('textarea', { rows: 1, maxlength: 600, placeholder: 'Type a message...', 'aria-label': 'Message' });
    const send = h('button', { class: 'btn', type: 'button' }, 'Send');
    const inBox = h('div', { class: 'chat-in' }, input, send);
    const status = h('div', { class: 'chat-status' });
    const chips = h('div', { class: 'chips' });
    const actions = h('div', { class: 'chat-actions' });
    const idIn = h('input', { type: 'text', maxlength: 6, class: 'id-in', placeholder: 'aB3dE', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Punishment ID' });
    const idGo = h('button', { class: 'btn', type: 'button' }, 'Continue');
    const idBox = h('div', { class: 'id-box', hidden: true }, h('b', {}, '#'), idIn, idGo);
    const sendId = () => { const v = idIn.value.replace(/^#/, '').trim(); if (!/^[A-Za-z0-9]{5}$/.test(v)) { idBox.classList.add('bad'); return; } idBox.classList.remove('bad'); submit('#' + v); };
    idGo.onclick = sendId; idIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendId(); } }); idIn.addEventListener('input', () => idBox.classList.remove('bad'));
    const typing = h('div', { class: 'msg b typing', hidden: true }, h('img', { class: 'av rex', src: LOGO, alt: '' }), h('div', { class: 'bd' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i'))));
    const blocks = (list, live) => (list || []).map((b) => {
      if (b.t === 'table') return h('div', { class: 'rb' }, b.title ? h('div', { class: 'rb-t' }, b.title) : null,
        h('div', { class: 'rb-scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ...b.cols.map((c) => h('th', {}, c)))), h('tbody', {}, ...b.rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, String(c)))))))));
      if (b.t === 'bars') { const max = Math.max(1, ...b.items.map((i) => i[1])); return h('div', { class: 'rb' }, b.title ? h('div', { class: 'rb-t' }, b.title) : null,
        ...b.items.map(([l, v]) => h('div', { class: 'rb-bar' }, h('span', { class: 'rb-l' }, l), h('span', { class: 'rb-track' }, h('i', { style: 'width:' + Math.round(v / max * 100) + '%' })), h('b', {}, String(v) + (b.unit || ''))))); }
      if (b.t === 'slider') { const val = h('b', { class: 'rb-v' }, b.names ? b.names[b.value] : String(b.value));
        const inp = h('input', { type: 'range', min: b.min, max: b.max, step: b.step || 1, value: b.value, disabled: !live || busy });
        inp.oninput = () => { val.textContent = b.names ? b.names[+inp.value] : inp.value; };
        const ends = h('div', { class: 'rb-ends' }, h('span', {}, b.names ? b.names[0] : String(b.min)), h('span', {}, b.names ? b.names[b.names.length - 1] : String(b.max)));
        return h('div', { class: 'rb' }, h('div', { class: 'rb-t' }, b.label || 'Pick a level', ' ', val), inp, ends,
          h('button', { type: 'button', class: 'btn sm', disabled: !live || busy, onclick: () => submit('', 'sl:' + inp.value) }, 'Use this')); }
      if (b.t === 'select') { const sel = h('select', { disabled: !live || busy, 'aria-label': b.title || 'Pick one' }, ...b.options.map((o, i) => h('option', { value: String(i) }, o)));
        return h('div', { class: 'rb' }, b.title ? h('div', { class: 'rb-t' }, b.title) : null, h('div', { class: 'rb-pick' }, sel, h('button', { type: 'button', class: 'btn sm', disabled: !live || busy, onclick: () => submit('', 'sel:' + sel.value) }, 'Use this'))); }
      if (b.t === 'links') return h('div', { class: 'rb-links' }, ...b.items.map(([l, u]) => { const s = safeHref(u); return s ? h('a', { class: 'btn sm', href: s }, l) : null; }));
      return null; });
    const row = (m, live, cont) => {
      if (m.f === 'd') return h('div', { class: 'divider' }, h('span', {}, m.x));
      const tm = new Date(m.t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return h('div', { class: 'msg ' + m.f + (cont ? ' cont' : '') }, avatar(m),
        h('div', { class: 'bd' }, h('div', { class: 'who' }, m.f === 'u' ? me.user.name : m.f === 's' ? 'Rex team' : 'Rex', h('small', {}, ' ' + tm)),
          h('div', { class: 'tx' }, md(m.x)), ...blocks(m.b, live), m.u ? h('a', { class: 'btn sm discord', href: m.u, target: '_blank', rel: 'noopener noreferrer', style: 'margin-top:8px' }, m.u.includes('/channels/') ? 'Open my ticket' : 'Join the Rex server') : null));
    };
    let shown = 0, busy = false;
    const paint = (full) => {
      const msgs = full.msgs || [];
      if (msgs.length < shown) { log.replaceChildren(); shown = 0; }
      typing.remove();
      msgs.slice(shown).forEach((m, i) => { const k = shown + i, p = msgs[k - 1]; log.append(row(m, (!!full.slider || !!(full.input && full.input.mode === 'buttons')) && k === msgs.length - 1, !!p && p.f === m.f && m.f !== 'd')); });
      if (msgs.length !== shown) log.scrollTop = log.scrollHeight;
      shown = msgs.length; current = full;
      const closed = full.status === 'closed', locked = full.locked;
      const im = (full.input && full.input.mode) || 'text', hideBox = closed || im === 'buttons' || im === 'none' || im === 'other' || im === 'id';
      inBox.hidden = hideBox; idBox.hidden = closed || im !== 'id';
      input.disabled = send.disabled = locked || busy;
      input.placeholder = closed ? 'This chat is closed, you can\'t send messages' : full.phase === 'opening' ? 'Rex is opening your ticket...' : locked ? 'Use the buttons above' : im === 'other' ? 'Something else' : 'Type a message...';
      status.replaceChildren(h('span', { class: 'dot ' + (closed ? 'off' : 'on') }), full.label || (closed ? 'Closed' : 'Open'));
      const oth = im === 'other' ? full.input.other : null;
      const mk = ([label, value]) => {
        if (value === oth) { const ti = h('input', { type: 'text', maxlength: 300, placeholder: full.input.placeholder || 'Something else', 'aria-label': 'Something else', disabled: busy });
          const go = h('button', { type: 'button', class: 'go', 'aria-label': 'Send', disabled: busy }, '\u2192');
          const fire = () => { if (ti.value.trim()) submit(ti.value); };
          ti.addEventListener('input', () => wrap.classList.toggle('has', !!ti.value.trim())); ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fire(); } }); go.onclick = fire;
          const wrap = h('div', { class: 'chip-input' }, ti, go); return wrap; }
        return h('button', { type: 'button', class: 'chip' + (String(value).startsWith('pun:') ? ' big' : ''), disabled: busy, onclick: () => submit('', value) }, label);
      };
      chips.className = 'chips' + (full.chips && full.chips.length > 3 ? ' stack' : '');
      chips.replaceChildren(...((!closed && full.chips) || []).map(mk));
      if (im === 'id') idIn.value = '';
      actions.replaceChildren(
        (!closed && full.type !== 'feedback') ? h('button', { class: 'btn ghost sm', type: 'button', onclick: closeChat }, 'End chat') : null,
        full.type === 'feedback' ? h('button', { class: 'btn ghost sm', type: 'button', onclick: home }, 'Back to support') : null,
        closed ? h('button', { class: 'btn ghost sm', type: 'button', onclick: del }, 'Delete for me') : null,
        closed ? h('button', { class: 'btn ghost sm', type: 'button', onclick: home }, 'Back to chats') : null);
      if (full.phase === 'opening') schedule();
    };
    async function submit(text, choice) {
      if (busy) return;
      text = (text || '').trim(); if (!text && !choice) return;
      busy = true; send.disabled = input.disabled = idIn.disabled = idGo.disabled = true; chips.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      if (!choice) input.value = '';
      // show their message at once, Rex "types" for a moment, then the reply arrives
      const label = choice ? ((current.chips.find((x) => x[1] === choice) || [])[0] || (/^(sel|sl):/.test(choice) ? choice.replace(/^sel:/, 'Server ').replace(/^sl:/, 'Level ') : choice)) : text;
      log.append(row({ f: 'u', t: Date.now() / 1000, x: label })); log.append(typing); typing.hidden = false; log.scrollTop = log.scrollHeight;
      try {
        const [full] = await Promise.all([api('/api/support/' + current.id + '/msg', { method: 'POST', body: choice ? { choice, theme: theme() } : { text, theme: theme() } }), new Promise((r) => setTimeout(r, 650))]);
        busy = false; idIn.disabled = idGo.disabled = false; shown = Math.max(0, shown); log.replaceChildren(); shown = 0; paint(full);
      } catch (e) { busy = false; toast(e.message, 'bad'); if (!choice) input.value = text; try { log.replaceChildren(); shown = 0; paint(await api('/api/support/' + current.id)); } catch (x) { /* ignore */ } }
      input.focus();
    }
    async function closeChat() { if (!(await rexDialog.confirm('End this chat?', 'You can\'t send more messages in it afterwards.', 'End chat'))) return; try { paint(await api('/api/support/' + current.id + '/close', { method: 'POST' })); } catch (e) { toast(e.message, 'bad'); } }
    async function del() { if (!(await rexDialog.confirm('Delete this chat?', 'It disappears from your list. The Rex team may still keep a copy for a while.', 'Delete', true))) return; try { await api('/api/support/' + current.id + '/delete', { method: 'POST' }); toast('Deleted', 'good'); home(); } catch (e) { toast(e.message, 'bad'); } }
    let polling = null;
    function schedule() { if (polling) return; polling = setTimeout(async () => { polling = null; if (!current) return; try { const f = await api('/api/support/' + current.id); if (f.msgs.length !== shown || f.phase !== current.phase) paint(f); else schedule(); } catch (e) { /* ignore */ } }, 2000); }
    send.onclick = () => submit(input.value);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input.value); } });
    root.replaceChildren(h('div', { class: 'chat' }, h('div', { class: 'chat-head' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: home }, '< Back'), h('img', { class: 'av rex sm', src: LOGO, alt: '' }), h('b', {}, 'Rex'), h('span', { class: 'muted small' }, types[c.type] || 'Support')), log, chips, status, idBox, inBox, actions));
    paint(c);
    timer = setInterval(async () => { if (document.hidden || !current || busy) return; try { const f = await api('/api/support/' + current.id); if (f.msgs.length !== shown || f.status !== current.status || f.label !== current.label || f.phase !== current.phase) { log.replaceChildren(); shown = 0; paint(f); } } catch (e) { /* ignore */ } }, 3000);
  }
  const deep = new URLSearchParams(location.search).get('chat');
  if (deep && /^[0-9a-f]{12}$/.test(deep)) openConv(deep); else home();
})();
