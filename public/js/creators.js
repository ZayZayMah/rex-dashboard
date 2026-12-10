'use strict';
/* Creator alerts: one big card per creator. Click a card to edit it, see a live preview and send a test. */
(function () {
  const PLAT = {
    youtube: { label: 'YouTube', prefix: 'www.youtube.com/@', color: '#FF0033', events: ['live', 'video'], re: /^[A-Za-z0-9_.\-]{3,60}$/ },
    twitch: { label: 'Twitch', prefix: 'www.twitch.tv/', color: '#9146FF', events: ['live'], re: /^[A-Za-z0-9_]{3,25}$/ },
    tiktok: { label: 'TikTok', prefix: 'www.tiktok.com/@', color: '#25F4EE', events: ['live', 'video'], re: /^[A-Za-z0-9_.]{2,24}$/ },
    kick: { label: 'Kick', prefix: 'kick.com/', color: '#53FC18', events: ['live'], re: /^[A-Za-z0-9_\-]{3,25}$/ },
  };
  const EXAMPLE = 'donuttguys';
  const DEFAULT = { live: '{person} is now live on {platform}', video: '{person} just uploaded a new video on {platform}' };
  const CAPS = { free: 3, premium: 8, priority: 15, ultra: 30 };

  function cleanHandle(platform, text) {
    const p = PLAT[platform]; let t = String(text || '').trim();
    if (!p || !t) return '';
    const m = t.match(/(?:youtube\.com\/(?:@|c\/|user\/)|twitch\.tv\/|tiktok\.com\/@|kick\.com\/)([^/?#\s]+)/i);
    if (m) t = m[1];
    t = t.replace(/^@+/, '');
    return p.re.test(t) ? t : '';
  }
  const fmt = (tpl, person, platform, title, url) => String(tpl || '').split('{person}').join(person).split('{platform}').join(platform).split('{title}').join(title).split('{url}').join(url).slice(0, 250);

  function control(ctx) {
    const { spec, locked, draft, set, guild, gid, tierOn, dirtyKeys } = ctx;
    const dis = locked ? true : null;
    const list = () => (Array.isArray(draft[spec.key]) ? draft[spec.key] : []);
    const cap = tierOn('ultra') ? CAPS.ultra : tierOn('priority') ? CAPS.priority : tierOn('premium') ? CAPS.premium : CAPS.free;
    const max = spec.maxitems || 30;
    const cache = {};                      // "platform:handle" -> lookup result
    const root = h('div', { class: 'crx' });
    let open = -1, adding = false;

    const put = (i, patch) => { const next = list().map((c) => ({ ...c })); Object.assign(next[i], patch); set(spec.key, next); };
    const chans = guild.channels.filter((c) => c.type === 'text' || c.type === 'announcement');
    const roles = guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position);

    async function lookup(platform, handle) {
      const key = platform + ':' + handle.toLowerCase();
      if (cache[key]) return cache[key];
      try {
        const r = await api('/api/guilds/' + gid + '/creator-check?platform=' + encodeURIComponent(platform) + '&handle=' + encodeURIComponent(handle));
        if (r.state !== 'unknown') cache[key] = r;
        return r;
      } catch (e) { return { state: 'unknown', why: e.message }; }
    }

    function avatar(c, size) {
      const p = PLAT[c.platform];
      const el = h('span', { class: 'crx-av ' + (size || ''), style: '--pc:' + p.color }, (c.name || c.handle || '?').slice(0, 1).toUpperCase());
      if (c.avatar) { const im = h('img', { src: c.avatar, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }); im.onerror = () => im.remove(); el.append(im); }
      return el;
    }

    function preview(c, info, kind) {
      const p = PLAT[c.platform];
      const person = c.name || (info && info.name) || c.handle || 'Creator';
      const title = (info && info.title) || 'Example title';
      const url = (info && info.url) || 'https://' + p.prefix + (c.handle || EXAMPLE);
      const head = fmt(c[kind + '_message'] || DEFAULT[kind], person, p.label, title, url);
      const descT = c.desc || (c.title_desc !== false ? '{title}' : '');
      const desc = descT ? fmt(descT, person, p.label, title, url) : '';
      const thumb = info && info.thumb;
      return h('div', { class: 'crx-embed', style: '--ec:' + (c.color || p.color) },
        h('div', { class: 'crx-ebody' },
          h('div', { class: 'crx-eauthor' }, avatar({ ...c, name: person }, 'xs'), h('span', {}, person)),
          h('div', { class: 'crx-etitle' }, head),
          desc ? h('div', { class: 'crx-edesc' }, descT === '{title}' ? h('b', {}, desc) : desc) : null,
          thumb ? h('img', { class: 'crx-eimg', src: thumb, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'crx-eimg generic', style: '--pc:' + p.color }, h('span', {}, '▶')),
          h('div', { class: 'crx-efoot' }, p.label + ' · Rex creator alerts' + (thumb ? '' : ' · generic picture (Rex could not get one)'))));
    }

    function editor(i) {
      const c = list()[i], p = PLAT[c.platform];
      const status = h('div', { class: 'crx-status muted small', role: 'status' });
      const prevHost = h('div', {});
      let kind = c.live === false && c.video !== false ? 'video' : 'live';
      let info = null, token = 0, timer = 0;

      const drawPreview = () => prevHost.replaceChildren(
        p.events.length > 1 ? h('div', { class: 'seg', style: 'margin-bottom:8px' }, p.events.map((k) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(kind === k), onclick: () => { kind = k; drawPreview(); } }, k === 'live' ? 'When live' : 'New upload'))) : null,
        preview(list()[i] || c, info, p.events.includes(kind) ? kind : 'live'));

      const input = h('input', { type: 'text', class: 'crx-in', maxlength: 80, placeholder: EXAMPLE, value: c.handle || '', disabled: dis, 'aria-label': p.label + ' username', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
      const box = h('div', { class: 'crx-url', 'data-state': '' }, h('span', { class: 'crx-pre' }, p.prefix), input);

      async function check() {
        const raw = input.value; const h2 = cleanHandle(c.platform, raw);
        const my = ++token;
        if (!raw.trim()) { box.dataset.state = ''; status.textContent = 'Type the username. Example: ' + p.prefix + EXAMPLE; info = null; drawPreview(); return; }
        if (!h2) { box.dataset.state = 'bad'; status.textContent = 'That can\'t be a ' + p.label + ' name.'; info = null; drawPreview(); return; }
        box.dataset.state = 'wait'; status.textContent = 'Checking...';
        const r = await lookup(c.platform, h2);
        if (my !== token) return;                                    // they kept typing: ignore the old answer
        if (r.state === 'valid') {
          box.dataset.state = 'ok'; status.textContent = 'Found ' + (r.name || h2) + '.'; info = r;
          const cur = list()[i];
          if (cur && (cur.handle !== h2 || cur.name !== (r.name || '') || cur.avatar !== (r.avatar || ''))) put(i, { handle: h2, name: r.name || '', avatar: r.avatar || '' });
        } else if (r.state === 'invalid') {
          box.dataset.state = 'bad'; status.textContent = 'There is no ' + p.label + ' account called ' + h2 + '.'; info = null;
          if ((list()[i] || {}).handle !== h2) put(i, { handle: h2 });
        } else {
          box.dataset.state = 'maybe'; info = null; status.textContent = r.why || 'Rex can\'t check this one right now (' + p.label + ' may be blocking lookups). You can still save it.';
          if ((list()[i] || {}).handle !== h2) put(i, { handle: h2 });
        }
        drawPreview();
      }
      input.addEventListener('input', () => { clearTimeout(timer); box.dataset.state = 'wait'; status.textContent = 'Checking...'; timer = setTimeout(check, 450); const h2 = cleanHandle(c.platform, input.value); if (h2 && h2 !== (list()[i] || {}).handle) put(i, { handle: h2, name: '', avatar: '' }); });
      input.addEventListener('paste', () => setTimeout(() => { const h2 = cleanHandle(c.platform, input.value); if (h2) input.value = h2; }, 0));

      const text = (label, key, ph, max2) => h('label', { class: 'field' }, h('span', { class: 'field-l' }, label),
        h('input', { type: 'text', maxlength: max2 || 200, placeholder: ph, value: c[key] || '', disabled: dis, oninput: (e) => { put(i, { [key]: e.target.value }); drawPreview(); } }));
      const sel = (label, key, opts, none) => h('label', { class: 'field' }, h('span', { class: 'field-l' }, label),
        (() => { const el = h('select', { disabled: dis, onchange: (e) => put(i, { [key]: e.target.value }) }, h('option', { value: '' }, none), opts.map((o) => h('option', { value: o.id }, o.name))); el.value = c[key] || ''; return el; })());
      const sw = (label, key, on) => { const b = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-checked': String(on), disabled: dis, 'aria-label': label }); b.addEventListener('click', () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); put(i, { [key]: v }); if (key === 'title_desc') drawPreview(); if (key === 'enabled') paint(); }); return h('div', { class: 'crx-sw' }, b, h('span', {}, label)); };
      const out = h('div', { class: 'hint', role: 'status' });
      const testBtn = (k, label) => h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: async (e) => {
        if (dirtyKeys().length) { out.textContent = 'Save your changes first, so the test uses them.'; return; }
        const b = e.currentTarget; b.disabled = true; out.textContent = 'Asking Rex...';
        try {
          const r = await api('/api/guilds/' + gid + '/alert-test', { method: 'POST', body: { id: c.id, kind: k } });
          const res = await waitForResult(r.id);
          out.textContent = res.ok ? (res.notes && res.notes[0]) || 'Sent.' : (Object.values(res.errors || {})[0] || 'Rex could not send it.');
        } catch (er) { out.textContent = er.message; }
        b.disabled = false;
      } }, label);

      const colorIn = h('input', { type: 'color', value: c.color || p.color, disabled: dis, 'aria-label': 'Embed colour', oninput: (e) => { put(i, { color: e.target.value }); drawPreview(); } });

      setTimeout(check, 0);
      return h('div', { class: 'crx-edit' },
        h('div', { class: 'crx-row' }, sw('This creator is on', 'enabled', c.enabled !== false), h('span', { class: 'muted small' }, 'Off = Rex stops watching them (the card stays here, greyed out).')),
        h('div', { class: 'field' }, h('span', { class: 'field-l' }, p.label + ' username'), box, status),
        h('div', { class: 'crx-grid' },
          p.events.includes('live') ? sw('Post when they go live', 'live', c.live !== false) : null,
          p.events.includes('video') ? sw('Post when they upload', 'video', c.video !== false) : null,
          sw('Show the title under the heading', 'title_desc', c.title_desc !== false)),
        h('details', { class: 'crx-more', open: true }, h('summary', {}, 'Message and embed'),
          text('Live message', 'live_message', DEFAULT.live, 200),
          p.events.includes('video') ? text('Upload message', 'video_message', DEFAULT.video, 200) : null,
          h('p', { class: 'muted small' }, 'Use {person} {platform} {title} {url}. Leave a message empty to use the default. The heading links to the video or stream.'),
          text('Text under the heading (optional, empty = the title)', 'desc', '{title}', 300),
          h('div', { class: 'crx-row' }, h('span', { class: 'field-l' }, 'Embed colour'), colorIn, h('button', { type: 'button', class: 'btn ghost sm', disabled: dis, onclick: () => { put(i, { color: '' }); colorIn.value = p.color; drawPreview(); } }, 'Reset')),
          h('div', { class: 'crx-grid' },
            sel('Post in a different channel', 'channel', chans.map((x) => ({ id: x.id, name: '#' + x.name })), 'The alerts channel'),
            sel('Ping a different role', 'role', roles.map((x) => ({ id: x.id, name: '@' + x.name })), 'The default role'))),
        h('div', { class: 'crx-prev' }, h('h4', {}, 'Preview'), h('p', { class: 'muted small' }, 'Uses their last upload when Rex can get it, otherwise a plain picture.'), prevHost),
        h('div', { class: 'crx-row', style: 'flex-wrap:wrap' },
          p.events.includes('live') ? testBtn('live', 'Send a live test') : null, p.events.includes('video') ? testBtn('video', 'Send an upload test') : null,
          h('button', { type: 'button', class: 'btn danger sm', disabled: dis, onclick: async () => { if (await rexDialog.confirm('Remove ' + (c.name || c.handle) + '?', 'Rex stops watching them. Their card and message are deleted when you save.', 'Remove', true)) { set(spec.key, list().filter((_, j) => j !== i)); open = -1; paint(); } } }, 'Remove creator')),
        out);
    }

    function card(c, i) {
      const p = PLAT[c.platform], off = c.enabled === false, over = !off && list().slice(0, i).filter((x) => x.enabled !== false).length >= cap;
      const btn = h('button', { type: 'button', class: 'crx-card' + (off ? ' off' : '') + (open === i ? ' open' : ''), 'aria-expanded': String(open === i), style: '--pc:' + p.color,
        onclick: () => { open = open === i ? -1 : i; adding = false; paint(); } },
        avatar(c), h('span', { class: 'crx-meta' }, h('b', {}, c.name || c.handle || 'New creator'), h('span', { class: 'muted small' }, p.prefix + (c.handle || EXAMPLE))),
        h('span', { class: 'crx-pill' }, p.label), h('span', { class: 'crx-state' }, off ? 'Off' : over ? 'Over limit' : 'On'));
      return h('div', { class: 'crx-item' }, btn, open === i ? editor(i) : null);
    }

    function paint() {
      const cards = list().map(card);
      const add = adding
        ? h('div', { class: 'crx-pick' }, h('b', {}, 'Which platform?'), h('div', { class: 'crx-plats' }, Object.entries(PLAT).map(([k, p]) => h('button', { type: 'button', class: 'crx-plat', style: '--pc:' + p.color, onclick: () => {
          set(spec.key, list().concat([{ id: '', platform: k, handle: '', name: '', avatar: '', enabled: true, live: true, video: p.events.includes('video'), live_message: '', video_message: '', desc: '', color: '', role: '', channel: '', title_desc: true }]));
          open = list().length - 1; adding = false; paint(); } }, h('span', { class: 'crx-dot' }), p.label))), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { adding = false; paint(); } }, 'Cancel'))
        : h('button', { type: 'button', class: 'crx-add', disabled: locked || list().length >= max ? true : null, onclick: () => { adding = true; open = -1; paint(); } }, '+ Add a creator');
      root.replaceChildren(h('p', { class: 'muted small' }, list().filter((c) => c.enabled !== false).length + ' on · your plan follows ' + cap + '. YouTube and Twitch are reliable. TikTok and Kick sometimes block lookups.'), ...cards, add);
    }
    paint();
    return root;
  }
  window.rexCreators = { control, cleanHandle };
})();
