/* Rex AI rules page control: write rules in plain English, the AI turns them into exact rules, read them as cards, test, switch live.
   window.rexRules.control({ value, set, locked, guild, api }) -> element. Rules are plain data (see src/airules_core.py). */
(function () {
  const rid = () => 'r_' + Math.random().toString(16).slice(2, 10);
  function ctl(o) {
    const { set, locked, guild, api } = o;
    let rules = JSON.parse(JSON.stringify(o.value || []));
    const roleName = (id) => { const r = guild.roles.find((x) => x.id === id); return r ? '@' + r.name : 'a deleted role'; };
    const chanName = (id) => { const c = guild.channels.find((x) => x.id === id); return c ? '#' + c.name : 'a deleted channel'; };
    const list = (w) => (w || []).map((x) => '"' + x + '"').join(', ');
    const SENS = { low: 'very sure', normal: 'sure', high: 'fairly sure' };
    function cond(c) {
      switch (c.type) {
        case 'contains': return 'the message has ' + list(c.words) + (c.whole ? ' (whole word)' : '');
        case 'has_link': return 'the message has a link';
        case 'has_invite': return 'the message has a Discord invite';
        case 'mentions_gte': return 'it mentions ' + c.n + '+ people';
        case 'has_attachment': return 'it has a file or picture';
        case 'caps_gte': return 'it is ' + c.pct + '%+ CAPITALS';
        case 'length_gte': return 'it is ' + c.n + '+ characters long';
        case 'account_age_lt': return 'the account is under ' + c.days + ' day(s) old';
        case 'member_age_lt': return 'they joined under ' + c.days + ' day(s) ago';
        case 'has_role': return 'they have ' + roleName(c.role);
        case 'lacks_role': return 'they do not have ' + roleName(c.role);
        case 'status_contains': return 'their custom status has ' + list(c.words);
        case 'tag_contains': return 'their server tag has ' + list(c.words);
        case 'has_server_tag': return 'they wear a server tag';
        case 'username_contains': return 'their name has ' + list(c.words);
        case 'ai': return 'the AI is ' + (SENS[c.sure] || 'sure') + ' that: ' + c.question;
        case 'any': return '(' + (c.of || []).map(cond).join(' OR ') + ')';
        case 'not': return 'NOT (' + (c.of || []).map(cond).join(' or ') + ')';
        default: return c.type;
      }
    }
    function act(a) {
      switch (a.type) {
        case 'add_role': return 'give ' + roleName(a.role);
        case 'remove_role': return 'take away ' + roleName(a.role);
        case 'delete_message': return 'delete the message';
        case 'delete_recent': return 'delete their messages from the last ' + (a.hours % 24 === 0 ? a.hours / 24 + ' day(s)' : a.hours + ' hour(s)');
        case 'timeout': return 'time them out for ' + (a.minutes % 1440 === 0 ? a.minutes / 1440 + ' day(s)' : a.minutes % 60 === 0 ? a.minutes / 60 + ' hour(s)' : a.minutes + ' min');
        case 'dm': return 'send them a private message';
        case 'reply': return 'reply in the channel';
        case 'log': return 'write a note in the log';
        case 'kick': return 'KICK them';
        case 'ban': return 'BAN them';
        default: return a.type;
      }
    }
    const usesAI = (cs) => (cs || []).some((c) => c.type === 'ai' || (c.of && usesAI(c.of)));
    const usesStatus = (cs) => (cs || []).some((c) => c.type === 'status_contains' || (c.of && usesStatus(c.of)));
    const punishes = (r) => r.do.some((a) => ['delete_message', 'delete_recent', 'timeout', 'kick', 'ban'].includes(a.type));
    const when = { message: 'WHEN someone sends a message and', join: 'WHEN someone joins and', update: 'WHEN a member\u2019s status, tag, name or roles change and' };

    const host = h('div', { class: 'air' });
    function commit() { set(rules.map((r) => Object.assign({}, r))); paint(); }
    function badge(t, cls) { return h('span', { class: 'air-b ' + (cls || '') }, t); }

    const editing = new Set();
    function card(r, i) {
      const warn = [];
      if (usesAI(r.all)) warn.push(badge('Uses AI', 'ai'));
      if (punishes(r)) warn.push(badge('Punishes', 'bad'));
      if (usesStatus(r.all)) warn.push(badge('Needs Presence intent', 'info'));
      if (r.needs_confirm) warn.push(badge('Needs your OK', 'bad'));
      const live = r.mode === 'live';
      const tech = h('details', { class: 'air-tech' }, h('summary', {}, 'How it works'),
        h('div', { class: 'air-line' }, h('b', {}, when[r.on] || ''), ' ', (r.all.length ? r.all.map(cond).join(' AND ') : 'always'), ' ', h('b', {}, '\u2192 DO'), ' ', r.do.map(act).join(', then '), '.'),
        (r.only_channels || []).length ? h('div', { class: 'air-sub' }, 'Only in: ' + r.only_channels.map(chanName).join(', ')) : null,
        (r.skip_channels || []).length ? h('div', { class: 'air-sub' }, 'Skips: ' + r.skip_channels.map(chanName).join(', ')) : null,
        (r.skip_roles || []).length ? h('div', { class: 'air-sub' }, 'Ignores people with: ' + r.skip_roles.map(roleName).join(', ')) : null);
      const body = h('div', { class: 'air-body' },
        r.source ? h('div', { class: 'air-src' }, r.source) : null,
        tech,
        r.hits ? h('div', { class: 'air-sub' }, 'Matched ' + r.hits + ' time(s).') : null);
      const confirm = r.needs_confirm ? h('label', { class: 'air-confirm' },
        h('input', { type: 'checkbox', disabled: locked ? true : null, onchange: (e) => { if (e.target.checked) { r.do.forEach((a) => { if (a.type === 'kick' || a.type === 'ban') a.confirm = true; }); r.needs_confirm = false; r.enabled = true; commit(); } } }),
        ' I confirm this rule may kick or ban people. Staff and owners are never touched.') : null;
      const modeBtn = (m, label) => h('button', { type: 'button', class: 'air-seg' + (r.mode === m ? ' on ' + m : ''), disabled: locked || r.needs_confirm ? true : null,
        onclick: () => { if (m === 'live' && !confirmLive(r)) return; r.mode = m; commit(); } }, label);
      function editBox() {
        const nm = h('input', { type: 'text', maxlength: 60, value: r.name, 'aria-label': 'Rule name' });
        const tx = h('textarea', { rows: 3, maxlength: 600, 'aria-label': 'What this rule should do, in plain English' }, r.source || '');
        const msg = h('div', { class: 'muted small', role: 'status' });
        const save = h('button', { type: 'button', class: 'btn sm' }, 'Rebuild with the AI');
        save.addEventListener('click', async () => {
          const text = tx.value.trim();
          const name = nm.value.trim().slice(0, 60);
          if (text.length < 8) { msg.textContent = 'Describe what the rule should do.'; return; }
          if (text === (r.source || '').trim()) { r.name = name || r.name; editing.delete(r.id); commit(); return; }
          save.disabled = true; msg.textContent = 'The AI is rebuilding it...';
          try {
            const res = await api('/api/ai/airules-compile', { method: 'POST', body: { gid: guild.id, text } });
            if (!res.ok) { msg.textContent = res.message || 'The AI is not available right now.'; save.disabled = false; return; }
            const nr = (res.rules || [])[0];
            if (!nr) { msg.textContent = (res.notes || []).join(' ') || 'The AI could not turn that into a rule.'; save.disabled = false; return; }
            nr.id = r.id; nr.name = name || nr.name; nr.enabled = r.enabled; nr.hits = r.hits || 0;       // same rule, new behaviour, back in test mode
            rules[i] = nr; editing.delete(r.id); host.dataset.msg = 'Rule rebuilt and set back to test mode. Read it, then Save.';
            commit();
          } catch (e) { msg.textContent = (e && e.message) || 'Something went wrong. Try again.'; save.disabled = false; }
        });
        return h('div', { class: 'air-edit' }, h('label', {}, 'Name', nm), h('label', {}, 'What it should do (plain English)', tx),
          h('div', { class: 'ai-actions' }, save, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { editing.delete(r.id); paint(); } }, 'Cancel')), msg);
      }
      return h('div', { class: 'air-card' + (r.enabled ? '' : ' off') },
        h('div', { class: 'air-head' }, h('b', { class: 'air-name' }, r.name), h('div', { class: 'air-badges' }, warn)),
        body, editing.has(r.id) ? editBox() : null, confirm,
        h('div', { class: 'air-foot' },
          h('div', { class: 'air-segs', role: 'group', 'aria-label': 'Mode' }, modeBtn('test', 'Test mode'), modeBtn('live', 'Live')),
          h('label', { class: 'air-on' }, h('input', { type: 'checkbox', checked: r.enabled ? true : null, disabled: locked || r.needs_confirm ? true : null, onchange: (e) => { r.enabled = e.target.checked; commit(); } }), ' On'),
          h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => { editing.add(r.id); paint(); } }, 'Edit'),
          h('button', { type: 'button', class: 'btn ghost sm', disabled: locked ? true : null, onclick: () => { if (window.confirm('Delete the rule "' + r.name + '"?')) { rules.splice(i, 1); commit(); } } }, 'Delete')));
    }
    function confirmLive(r) {
      return window.confirm('Switch "' + r.name + '" to LIVE?\n\nRex will really do this: ' + r.do.map(act).join(', then ') + '.\n\nTip: leave it in test mode for a day first and check the log channel.');
    }

    function paint() {
      const ta = h('textarea', { rows: 6, maxlength: 3000, disabled: locked ? true : null, 'aria-label': 'Your rules in plain English',
        placeholder: 'One rule per line. For example:\nAnyone with a Minecraft server tag or status gets the @Minecrafter role.\nIf someone says something negative about our service, delete their messages from the last 2 days and time them out for 1 hour.\nNew accounts under 3 days old can\u2019t post links.' });
      const status = h('div', { class: 'muted small', role: 'status' });
      const go = h('button', { type: 'button', class: 'btn sm', disabled: locked ? true : null }, 'Turn into rules');
      go.addEventListener('click', async () => {
        const text = ta.value.trim();
        if (text.length < 8) { status.textContent = 'Write at least one rule first.'; return; }
        go.disabled = true; ta.disabled = true; status.textContent = 'The AI is reading your rules...';
        try {
          const r = await api('/api/ai/airules-compile', { method: 'POST', body: { gid: guild.id, text } });
          if (!r.ok) { status.textContent = r.message || 'The AI is not available right now.'; }
          else {
            (r.rules || []).forEach((x) => { x.id = rid(); rules.push(x); });
            rules = rules.slice(0, 500);
            set(rules.map((x) => Object.assign({}, x)));
            ta.value = '';
            const n = (r.rules || []).length;
            host.dataset.msg = (n ? 'Added ' + n + ' rule(s) in test mode. Read them below, then Save. ' : 'No rules were made. ') + (r.notes || []).join(' ');
            paint(); return;
          }
        } catch (e) { status.textContent = (e && e.message) || 'Something went wrong. Try again.'; }
        go.disabled = false; ta.disabled = false;
      });
      const presence = h('details', { class: 'air-help' }, h('summary', {}, 'Status rules not working? Turn on the Presence intent'),
        h('ol', {}, h('li', {}, 'Open the Discord Developer Portal (discord.com/developers/applications) and pick the Rex application.'),
          h('li', {}, 'Open the Bot tab and scroll to Privileged Gateway Intents.'),
          h('li', {}, 'Turn on Presence Intent (and keep Server Members and Message Content on), then save.'),
          h('li', {}, 'Restart Rex. Rules about custom statuses only run after this. Server tags and names don\u2019t need it.')));
      host.replaceChildren(
        host.dataset.msg ? h('div', { class: 'air-msg', role: 'status' }, host.dataset.msg) : null,
        rules.length ? h('div', { class: 'air-list' }, rules.map(card)) : h('div', { class: 'muted' }, 'No extra rules yet. When you describe something the normal settings cannot do, the AI adds it here.'),
        h('details', { class: 'air-add air-new' }, h('summary', {}, 'Add a rule yourself'), h('p', { class: 'muted small' }, 'Plain English, one per line. The AI turns each into an exact rule. New rules start in test mode: Rex only writes what it would have done in your log channel.'), ta, h('div', { class: 'ai-actions' }, go), status),
        presence,
        h('p', { class: 'muted small' }, 'Rex never punishes staff, admins, the server owner or bots with a rule. If a rule punishes too many people in a minute, every rule here goes back to test mode for 10 minutes.'));
    }
    paint();
    return host;
  }
  window.rexRules = { control: ctl };
})();
