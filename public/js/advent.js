'use strict';
/* Advent calendar: sign-in required, one door per day, shared with the Discord message (the Worker decides and records every claim). */
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('advent');
  if (REX.blocked) return;
  if (!me) return app.replaceChildren(stateScreen('Log in to open your doors', 'The Advent calendar is tied to your Discord account, so the website and the Rex message in Discord never give you a duplicate prize.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')));
  const wrap = h('div', { class: 'wrap adv' });
  app.replaceChildren(wrap);
  let S = null, showOdds = false, pick = null, busy = false;
  const guard = async (fn) => { try { return await fn(); } catch (e) { toast(e.message || 'Something went wrong', 'bad'); return null; } };
  const tierBadge = (t) => h('span', { class: 'adv-tier ' + t }, t[0].toUpperCase() + t.slice(1));
  const left = (t) => { const s = Math.max(0, t - Math.floor(Date.now() / 1000)); return Math.floor(s / 3600) + 'h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + 'm ' + String(s % 60).padStart(2, '0') + 's'; };

  async function load() { S = await guard(() => api('/api/advent/state')); draw(); }

  function prizeCard(c) {
    const p = c.prize;
    const kids = [h('div', { class: 'adv-prize' }, h('img', { src: p.img, alt: p.name, width: 120, height: 120 }), h('div', {}, tierBadge(p.tier), h('h3', { style: 'margin:6px 0' }, p.name), h('p', { class: 'muted small', style: 'margin:0' }, p.desc)))];
    if (c.state === 'pending') kids.push(serverPick(c));
    else if (c.state === 'queued') kids.push(h('p', { class: 'muted small' }, 'Rex is applying this now. It takes a few seconds.'));
    else if (c.state === 'applied') kids.push(h('p', { class: 'small', style: 'color:#6ed28c' }, '✓ Applied' + (p.kind === 'branding' ? '. Use /ultra status, picture or nickname in your server.' : '.')));
    else if (c.state === 'failed') kids.push(h('p', { class: 'small', style: 'color:#ff8a8a' }, 'Rex could not apply this (it may not be in that server any more). Tell the Rex team in the support server.'));
    else if (c.state === 'exchanged') kids.push(h('p', { class: 'small muted' }, 'Swapped for a Gift Giver profile tag.'));
    return h('div', { class: 'frame stack' }, ...kids);
  }

  function serverPick(c) {
    const box = h('div', { class: 'stack' }, h('p', { class: 'small' }, 'Pick the server that gets this prize.'));
    const sel = h('select', {}, h('option', { value: '' }, 'Loading your servers...'));
    box.append(sel);
    guard(() => api('/api/advent/servers?day=' + c.day)).then((r) => {
      const list = (r && r.servers) || [];
      sel.replaceChildren(h('option', { value: '' }, list.length ? 'Choose a server' : 'No servers available'), ...list.map((g) => h('option', { value: g.id }, g.name)));
    });
    box.append(h('div', { class: 'row-b' },
      h('button', { class: 'btn', type: 'button', onclick: async () => { if (!sel.value) return toast('Choose a server first', 'bad'); const r = await guard(() => api('/api/advent/apply', { method: 'POST', body: { day: c.day, gid: sel.value } })); if (r) { toast('Applying...', 'ok'); setTimeout(load, 2500); load(); } } }, 'Give it to this server'),
      h('button', { class: 'btn ghost', type: 'button', onclick: async () => { const r = await guard(() => api('/api/advent/exchange', { method: 'POST', body: { day: c.day } })); if (r) { toast(r.message, 'ok'); load(); } } }, 'Swap for a profile tag')));
    return box;
  }

  function odds() {
    const o = S.odds;
    return h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'What can I get? (Day ' + o.day + ' odds)'),
      h('p', { class: 'muted small', style: 'margin:0' }, 'The later the day, the better your chances at rare prizes. Christmas Day is the best.'),
      ...o.tiers.map((t) => h('div', {}, h('div', { style: 'display:flex;gap:8px;align-items:center;margin-top:8px' }, tierBadge(t.tier), h('b', {}, t.one_in ? '1 in ' + t.one_in.toLocaleString() : t.pct + '%')),
        h('div', { class: 'adv-grid' }, ...t.prizes.map((p) => h('div', {}, h('img', { src: p.img, alt: p.name, loading: 'lazy', width: 130, height: 130 }), h('small', { class: 'muted' }, p.name)))))));
  }

  function doors() {
    const day = S.state.day, grid = h('div', { class: 'adv-doors' });
    for (let d = 1; d <= 25; d++) {
      const c = S.claims[d], open = !!c, isToday = d === day;
      grid.append(h('button', { type: 'button', class: 'adv-door' + (open ? ' open' : '') + (isToday ? ' today' : '') + (d > day ? ' future' : ''), title: open ? c.prize.name : d > day ? 'Not open yet' : 'Open',
        onclick: () => { if (open) pick = c; else if (isToday) { claimNow(); return; } draw(); } },
        open ? h('img', { src: c.prize.img, alt: '', loading: 'lazy' }) : null, h('span', {}, String(d))));
    }
    return grid;
  }

  async function claimNow() {
    if (busy) return; busy = true;
    const r = await guard(() => api('/api/advent/claim', { method: 'POST', body: {} }));
    busy = false;
    if (r) { pick = r.claim; toast(r.already ? 'You already opened today\'s door' : 'You got ' + r.claim.prize.name + '!', 'ok'); await load(); }
  }

  function draw() {
    if (!S) return;
    const st = S.state;
    if (!st.on) return wrap.replaceChildren(h('img', { class: 'adv-banner', src: '/img/advent/banner.png', alt: 'Rex Advent Calendar' }), h('div', { class: 'well center', style: 'margin-top:18px' }, h('h2', {}, 'The calendar is not open right now'), h('p', { class: 'muted' }, 'It opens in December. Join the support server to hear when the first door opens.')));
    if (st.day > 25) {
      const f = S.finale || { best: [] };
      return wrap.replaceChildren(h('div', { class: 'adv-fin' }, h('img', { class: 'hero', src: '/img/advent/merry-christmas.png', alt: 'Merry Christmas from Rex' }),
        h('p', { class: 'muted' }, f.total + ' doors opened by ' + f.people + ' people.'),
        f.best.length ? h('div', { class: 'frame stack' }, h('h3', { style: 'margin:0' }, 'Some of the best prizes given out'), h('div', { class: 'adv-grid' }, ...f.best.map((b) => h('div', {}, h('img', { src: b.img, alt: b.name, width: 130, height: 130 }), h('small', {}, b.name + ' × ' + b.n))))) : null,
        S.profile.claimed ? h('p', {}, 'You opened ' + S.profile.claimed + ' door' + (S.profile.claimed === 1 ? '' : 's') + '. Thank you for celebrating with us!') : null));
    }
    const today = S.today;
    const cd = h('b', {}, st.next_at ? left(st.next_at) : '');
    const claimBtn = today ? h('button', { class: 'btn ghost', type: 'button', disabled: true }, '✓ Opened today. Come back tomorrow') : h('button', { class: 'btn', type: 'button', onclick: claimNow }, '🎁 Open door ' + st.day);
    wrap.replaceChildren(
      h('img', { class: 'adv-banner', src: '/img/advent/banner.png', alt: 'Rex Advent Calendar' }),
      h('div', { class: 'adv-day' },
        h('div', { class: 'adv-today' }, h('img', { src: '/img/advent/day-' + String(st.day).padStart(2, '0') + '.png', alt: 'Day ' + st.day }),
          h('div', { class: 'in' }, h('h2', { style: 'margin:0' }, 'Day ' + st.day), h('p', { class: 'muted small', style: 'margin:0' }, 'One door per person per day, on the website or in Discord. Not both.'),
            claimBtn, st.day < 25 ? h('p', { class: 'small muted', style: 'margin:0' }, 'Next door in ', cd) : h('p', { class: 'small muted', style: 'margin:0' }, 'Merry Christmas! Best odds of the whole calendar today.'),
            h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { showOdds = !showOdds; draw(); } }, '🔎 What can I get?'))),
        h('div', { class: 'stack' }, h('h3', { style: 'margin:0' }, 'Your doors'), doors(), pick ? prizeCard(S.claims[pick.day] || pick) : (today ? prizeCard(today) : h('p', { class: 'muted small' }, 'Open today\'s door to find your prize.')))),
      showOdds ? h('div', { style: 'margin-top:18px' }, odds()) : null,
      S.profile && (S.profile.tags.length || Object.keys(S.profile.stickers).length || S.profile.lifetime) ? h('div', { class: 'frame', style: 'margin-top:18px' }, h('b', {}, 'Your Advent collection'), h('p', { class: 'small muted', style: 'margin:6px 0 0' }, [...S.profile.tags.map((t) => t.label), ...Object.entries(S.profile.stickers).map(([k, n]) => k.replace('sticker_', '') + ' sticker × ' + n), S.profile.lifetime ? '💖 Free Lifetime Ultra' : ''].filter(Boolean).join(' · '))) : null);
    const lt = wrap.querySelector('.in b'); if (lt && st.next_at) { cd.dataset.t = st.next_at; }
  }

  await load();
  setInterval(() => { const b = document.querySelector('.adv-today .in p b'); if (b && S && S.state.next_at) { b.textContent = left(S.state.next_at); if (S.state.next_at <= Math.floor(Date.now() / 1000)) load(); } }, 1000);
  setInterval(load, 60000);
})();
