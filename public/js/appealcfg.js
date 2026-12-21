'use strict';
/* Appeals: one grouped card instead of a long list of separate switches. */
(function () {
  const TYPES = [['ban', 'Bans'], ['timeout', 'Timeouts'], ['kick', 'Kicks'], ['warn', 'Warnings']];
  const WHERE = [['channel', 'Private channel', 'One staff-only channel per appeal'], ['thread', 'Private thread', 'A thread inside the appeals channel'], ['message', 'One message', 'The appeal text with Accept / Deny buttons']];
  const OUT = [['ban', 'Bans'], ['kick', 'Kicks'], ['timeout', 'Timeouts'], ['dm', 'DM the member']];

  function control(ctx) {
    const { spec, locked, draft, set, guild } = ctx;
    const dis = locked ? true : null;
    const cur = draft[spec.key] && typeof draft[spec.key] === 'object' && Object.keys(draft[spec.key]).length ? draft[spec.key] : null;
    const c = JSON.parse(JSON.stringify(cur || { enabled: true, types: { ban: true, timeout: false, kick: false, warn: false }, where: 'channel', channel_id: '', category_id: '', name_tpl: 'appeal-{username}', staff_role_id: '', limit: 3, cooldown_hours: 24, outside: { on: true, ban: true, kick: true, timeout: true, dm: true } }));
    const save = () => set(spec.key, JSON.parse(JSON.stringify(c)));
    const texts = guild.channels.filter((x) => x.type === 'text' || x.type === 'announcement');
    const cats = guild.channels.filter((x) => x.type === 'category');
    const roles = guild.roles.filter((r) => !r.managed).sort((a, b) => b.position - a.position);
    const root = h('div', { class: 'apx' });

    const pill = (label, on, cb, off) => h('button', { type: 'button', class: 'btn sm' + (on ? '' : ' ghost'), 'aria-pressed': on ? 'true' : 'false', disabled: dis || off || null, onclick: () => { cb(!on); save(); draw(); } }, (on ? '✓ ' : '') + label);
    const sel = (opts, val, on) => { const e = h('select', { disabled: dis }, opts.map((x) => h('option', { value: x[0] }, x[1]))); e.value = String(val == null ? '' : val); e.addEventListener('change', () => { on(e.value); save(); }); return e; };
    const num = (val, min, max, on) => h('input', { type: 'number', min, max, value: val, disabled: dis, style: 'width:90px', oninput: (e) => { const n = parseInt(e.target.value, 10); on(Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min); save(); } });
    const lab = (t, el) => h('label', { class: 'tt-f', style: 'min-width:170px;flex:1' }, h('span', {}, t), el);
    const box = (title, ...kids) => h('div', { class: 'tt', style: 'padding:14px;margin:10px 0' }, h('b', { style: 'display:block;margin-bottom:8px' }, title), ...kids);

    function draw() {
      const on = c.enabled;
      root.replaceChildren(
        box('Appeals', h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' }, pill(on ? 'Appeals are on' : 'Appeals are off', on, (v) => { c.enabled = v; }),
          h('span', { class: 'muted small' }, 'Members get an Appeal button in the DM Rex sends them.'))),
        on ? box('What can be appealed', h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, ...TYPES.map((t) => pill(t[1], !!c.types[t[0]], (v) => { c.types[t[0]] = v; })))) : null,
        on ? box('Where an appeal opens',
          h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px' }, ...WHERE.map((w) => h('button', { type: 'button', class: 'btn sm' + (c.where === w[0] ? '' : ' ghost'), title: w[2], disabled: dis, onclick: () => { c.where = w[0]; save(); draw(); } }, w[1]))),
          h('p', { class: 'muted small', style: 'margin:0 0 10px' }, WHERE.find((w) => w[0] === c.where)[2] + '.'),
          h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' },
            c.where === 'channel' ? lab('Category', sel([['', 'Same as tickets']].concat(cats.map((x) => [x.id, x.name])), c.category_id, (v) => { c.category_id = v; })) : lab('Appeals channel', sel([['', 'Choose a channel']].concat(texts.map((x) => [x.id, '#' + x.name])), c.channel_id, (v) => { c.channel_id = v; })),
            c.where === 'message' ? null : lab('Name (spaces become -)', h('input', { type: 'text', maxlength: 100, value: c.name_tpl, disabled: dis, placeholder: 'appeal-{username}', oninput: (e) => { c.name_tpl = e.target.value; save(); } })))) : null,
        on ? box('Rules', h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end' },
          lab('Staff role', sel([['', 'Ticket staff role']].concat(roles.map((r) => [r.id, r.name])), c.staff_role_id, (v) => { c.staff_role_id = v; })),
          lab('Appeals per person (0 = no limit)', num(c.limit, 0, 20, (v) => { c.limit = v; })),
          lab('Hours between appeals', num(c.cooldown_hours, 0, 720, (v) => { c.cooldown_hours = v; })))) : null,
        on ? box('Punishments made outside Rex', h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' },
          pill(c.outside.on ? 'Rex handles them' : 'Rex ignores them', c.outside.on, (v) => { c.outside.on = v; }),
          ...(c.outside.on ? OUT.map((t) => pill(t[1], !!c.outside[t[0]], (v) => { c.outside[t[0]] = v; })) : []))) : null);
    }
    draw();
    return root;
  }
  window.rexAppealCfg = { control };
})();
