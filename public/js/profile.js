'use strict';
(async function () {
  const app = document.getElementById('app');
  const me = await mountNav('profile');
  if (REX.blocked) return;
  if (!me) return app.replaceChildren(stateScreen('Log in first', 'Log in with Discord to see your Rex profile.', h('a', { class: 'btn', href: '/auth/login' }, 'Log in with Discord')));

  let data = null, fast = null, tries = 0, secretOpen = false, taps = 0;
  const hero = h('div', { class: 'prof-hero' });
  const body = h('div', { class: 'wrap narrow stack', style: 'padding-bottom:60px' });
  app.replaceChildren(hero, body);

  function bar(pct) { return h('div', { class: 'xpbar', role: 'progressbar', 'aria-valuenow': String(Math.round(pct)), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i', { style: 'width:' + Math.max(2, Math.min(100, pct)) + '%' })); }

  function draw() {
    const u = data.user, p = data.profile;
    const totalXp = p ? p.servers.reduce((a, s) => a + s.xp, 0) + (p.web_xp || 0) : 0;
    const best = p && p.servers.length ? p.servers[0] : null;
    hero.replaceChildren(h('div', { class: 'wrap narrow center' },
      h('img', { class: 'prof-avatar', src: u.avatar_url, alt: '', width: 128, height: 128, onclick: () => { if (++taps >= 7 && !secretOpen) { secretOpen = true; draw(); } } }),
      h('h1', {}, u.name), h('div', { class: 'muted' }, '@' + u.username),
      h('div', { style: 'display:flex;gap:8px;justify-content:center;margin-top:10px;flex-wrap:wrap' },
        p && p.account_premium ? tierBadge('premium') : null, ...((data.advent && data.advent.tags) || []).map((t) => h('span', { class: 'badge' }, t.label)), data.advent && data.advent.lifetime ? h('span', { class: 'badge warn' }, '💖 Lifetime Ultra') : null, data.is_owner ? h('span', { class: 'badge warn' }, 'Rex owner') : null)));
    body.replaceChildren();
    if (!p) {
      body.append(h('div', { class: 'well center' }, h('span', { class: 'spin' }), h('p', { class: 'muted', style: 'margin:10px 0 0' }, !data.bot_online ? 'Rex looks offline right now. Your stats will appear as soon as it is back.' : tries > 25 ? 'Still fetching. Rex is busy, this can take a minute.' : 'Fetching your stats from Rex...')));
    } else {
      body.append(h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('b', {}, fmtNum(totalXp)), h('span', {}, 'Total XP')),
        h('div', { class: 'stat' }, h('b', {}, fmtNum(p.servers.length)), h('span', {}, 'Servers with Rex')),
        h('div', { class: 'stat' }, h('b', {}, best ? 'Lv ' + best.level : '-'), h('span', {}, best ? 'Best level' : 'No levels yet')),
        h('div', { class: 'stat' }, h('b', {}, fmtNum(p.web_xp || 0)), h('span', {}, 'Website XP'))));
      if (!p.servers.length) body.append(h('div', { class: 'well center' }, h('p', { class: 'muted', style: 'margin:0' }, 'Rex has no XP or coins recorded for you yet. Chat in a server with Rex to get started.')));
      else body.append(h('div', { class: 'ledger' }, p.servers.map((s) => {
        const into = s.xp % s.xp_per_level, pct = (into / s.xp_per_level) * 100;
        return h('div', { class: 'prof-srv' },
          guildIcon({ name: s.name, icon_url: s.icon ? 'https://cdn.discordapp.com/icons/' + s.id + '/' + s.icon + '.png?size=96' : null }),
          h('div', { class: 'grow' },
            h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, h('b', {}, s.name), s.tier !== 'free' ? tierBadge(s.tier) : null),
            h('div', { class: 'muted small' }, 'Level ' + s.level + '  -  ' + fmtNum(s.xp) + ' XP' + (s.rank ? '  -  Rank ' + s.rank + ' of ' + s.ranked : '')),
            bar(pct),
            s.coins != null ? h('div', { class: 'muted small' }, fmtNum(s.coins) + ' coins' + (s.games ? '  -  ' + s.games + ' games, ' + fmtNum(s.won) + ' won, ' + fmtNum(s.lost) + ' lost' : '')) : null,
            s.roblox ? h('div', { class: 'muted small' }, 'Roblox: ' + s.roblox) : null));
      })));
      if (p.account_premium) body.append(h('div', { class: 'frame' }, h('b', {}, 'Account premium is active'),
        h('div', { class: 'muted small' }, p.account_premium.expires ? 'Until ' + fmtDate(p.account_premium.expires) : 'Never expires')));
    }
    const dv = data.developer;
    if (dv && (dv === 'approved' || dv === 'owner')) body.append(h('div', { class: 'frame', style: 'text-align:center' }, h('h3', {}, 'Developer tools'), h('p', { class: 'muted small' }, 'Link a Roblox game to a Rex server.'), h('a', { class: 'btn', href: '/developer' }, 'Open developer page')));
    else if (dv === 'pending') body.append(h('div', { class: 'frame', style: 'text-align:center' }, h('b', {}, 'Developer request sent'), h('div', { class: 'muted small' }, 'A Rex owner will look at it.')));
    else if (secretOpen && dv) {
      const why = h('input', { type: 'text', maxlength: 300, placeholder: 'What will you build? (short)' });
      body.append(h('div', { class: 'frame stack' }, h('h3', {}, 'Developer access'), h('p', { class: 'muted small' }, (dv === 'denied' ? 'Your last request was declined. You can ask again after a week. ' : dv === 'revoked' ? 'Your access was removed. ' : '') + 'Developers can link Roblox games to Rex. A Rex owner has to approve you, and the server needs Rex Ultra.'), why,
        h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api('/api/developer/request', { method: 'POST', body: { note: why.value } }); toast('Request sent', 'ok'); data.developer = 'pending'; draw(); } catch (e) { toast(e.message, 'bad'); } } }, 'Ask for access')));
    }
    if (data.is_owner) body.append(h('div', { class: 'frame', style: 'text-align:center' },
      h('h3', {}, 'Rex owner tools'), h('p', { class: 'muted small' }, 'Codes, servers, users and website settings.'),
      me.owner_mode ? h('a', { class: 'btn', href: '/owner' }, 'Open owner mode')
        : h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api('/api/owner/mode', { method: 'POST', body: { on: true } }); location.href = '/owner'; } catch (e) { toast(e.message, 'bad'); } } }, 'Enter Owner Mode')));
    if (me.beta && me.beta.email) {
      const box = h('div', { class: 'well' }, h('h3', {}, 'Email updates'), h('p', { class: 'muted small' }, 'Loading...'));
      body.append(box);
      api('/api/email/prefs').then((pr) => {
        const row = (title, desc, on, set) => {
          const sw = h('button', { type: 'button', class: 'rocker', role: 'switch', 'aria-checked': String(!!on), 'aria-label': title });
          sw.addEventListener('click', async () => { const next = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(next)); try { await set(next); toast(next ? 'Turned on' : 'Turned off', 'good'); } catch (e) { sw.setAttribute('aria-checked', String(!next)); toast(e.message, 'bad'); } });
          return h('div', { class: 'beta-row' }, h('div', {}, h('b', {}, title), h('div', { class: 'muted small' }, desc)), sw);
        };
        if (pr.owner) return box.replaceChildren(h('h3', {}, 'Email preferences'), h('p', { class: 'muted small' }, 'Rex owners never receive these emails.'));
        if (!pr.has_email) return box.replaceChildren(h('h3', {}, 'Email preferences'), h('p', { class: 'muted small' }, 'Your Discord account has no verified email, so there is nothing to send to.'));
        box.replaceChildren(h('h3', {}, 'Email preferences'), h('p', { class: 'muted small' }, 'Sent to ' + pr.email + '. Pick the kinds of email you want. Every email has an unsubscribe link.'),
          ...pr.tags.map((t) => row(t.name, t.desc || '', pr.all && t.on, (on) => api('/api/email/prefs', { method: 'PUT', body: { tags: { [t.id]: on } } }))),
          row('Important notices', 'Account and security messages, like a server being banned. Recommended.', pr.push && pr.all, (on) => api('/api/email/prefs', { method: 'PUT', body: { push: on } })),
          h('p', { class: 'small', style: 'margin-top:10px' }, h('a', { href: '/' + pr.uid + '/email' }, 'Open the full email preferences page')));
      }).catch((e) => box.replaceChildren(h('h3', {}, 'Email preferences'), h('p', { class: 'muted small' }, e.message)));
    }
    if (me.beta && me.beta.support) body.append(h('div', { class: 'well' }, h('h3', {}, 'Need help?'), h('p', { class: 'muted small' }, 'Chat with the Rex helper. If it cannot solve it, a real person joins.'), h('a', { class: 'btn', href: '/support' }, 'Open support chat')));
    const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const exportData = async () => {
      const res = await fetch('/api/me/export', { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Could not export.');
      const blob = await res.blob(), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'rex-my-data.json'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files && fileIn.files[0]; fileIn.value = '';
      if (!f) return;
      if (f.size > 20000) return toast('That file is too big to be a Rex data file.', 'bad');
      try {
        const data = JSON.parse(await f.text());
        const r = await api('/api/me/import', { method: 'POST', body: { data } });
        toast(r.changed ? 'Imported ' + r.changed + ' setting' + (r.changed === 1 ? '' : 's') + '.' : 'Nothing new to import.', 'good');
        load();
      } catch (e) { toast(e.name === 'SyntaxError' ? 'That is not a Rex data file.' : e.message, 'bad'); }
    });
    body.append(h('div', { class: 'well' }, h('h3', {}, 'Your data'),
      h('p', { class: 'muted small' }, 'Rex keeps your Discord ID, name, avatar, email (if shared), the servers you can manage and your stats so the website can work. You can remove it at any time. Logging in again recreates a fresh record.'),
      h('p', { class: 'muted small' }, 'Exporting saves your website preferences (like which emails you want) to a file. Your servers and personal details are never included.'),
      h('div', { class: 'row', style: 'gap:10px;align-items:center;flex-wrap:wrap' },
        h('button', { class: 'btn danger sm', type: 'button', onclick: async () => {
          const pick = await rexDialog.choose('Delete your website data?', 'You will be logged out. Your XP in Discord servers is not affected. You can save a copy of your preferences first and import it later.', 'Delete my data', 'Download a copy, then delete', true);
          if (!pick) return;
          try {
            if (pick === 'extra') await exportData();
            await api('/api/me/delete', { method: 'POST', body: {} }); location.href = '/';
          } catch (e) { toast(e.message, 'bad'); }
        } }, 'Delete my website data'),
        h('button', { class: 'btn ghost sm faint', type: 'button', title: 'Load a file you exported earlier', onclick: () => fileIn.click() }, 'Import data'),
        fileIn)));
  }

  async function load() {
    try { data = await api('/api/profile'); } catch (e) { return toast(e.message, 'bad'); }
    draw();
    if (!data.profile && !fast) fast = setInterval(async () => { tries++; await load(); }, tries > 25 ? 5000 : 1500);
    else if (data.profile && fast) { clearInterval(fast); fast = null; }
  }
  await load();
  setInterval(() => { if (!document.hidden) load(); }, 30000);
})();
