'use strict';
(async function () {
  const app = document.getElementById('app');
  await mountNav('');
  if (REX.blocked) return;
  const gid = new URLSearchParams(location.search).get('g') || '';
  let lb;
  try { lb = await api('/api/leaderboard?g=' + encodeURIComponent(gid)); } catch (e) {
    return app.replaceChildren(stateScreen('No leaderboard here', e.message || 'This server has not turned on a public leaderboard.', h('a', { class: 'btn ghost', href: '/' }, 'Home')));
  }
  document.title = lb.name + ' leaderboard - Rex';
  const max = Math.max(1, ...lb.top.map((r) => r.xp));
  const num = (n) => Number(n).toLocaleString();
  const rows = lb.top.map((r, i) => h('div', { class: 'lb-row' + (i < 3 ? ' top' : '') }, [
    h('span', { class: 'lb-rank' }, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1)),
    r.avatar ? h('img', { class: 'lb-av', src: r.avatar, alt: '', width: 38, height: 38, loading: 'lazy' }) : h('span', { class: 'lb-av' }),
    h('div', { class: 'lb-mid' }, [h('div', { class: 'lb-name' }, r.name), h('div', { class: 'lb-bar' }, h('i', { style: 'width:' + Math.max(2, Math.round(r.xp / max * 100)) + '%' }))]),
    h('div', { class: 'lb-num' }, [h('b', {}, 'Level ' + num(r.level)), h('br'), num(r.xp) + ' XP']),
  ]));
  app.replaceChildren(h('div', { class: 'lb-wrap' }, [
    h('div', { class: 'lb-head' }, [
      lb.icon ? h('img', { class: 'lb-icon', src: lb.icon, alt: '', width: 56, height: 56 }) : h('span', { class: 'lb-icon' }),
      h('div', {}, [h('h1', {}, lb.name), h('div', { class: 'lb-sub' }, num(lb.members) + ' members · top ' + lb.top.length + ' by XP')]),
    ]),
    ...(rows.length ? rows : [h('p', { class: 'lb-sub' }, 'Nobody has earned XP here yet.')]),
    h('div', { class: 'lb-foot' }, 'Updated ' + new Date(lb.ts * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + ' · Powered by Rex'),
  ]));
})();
