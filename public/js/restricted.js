'use strict';
/* The only page a restricted account or connection can use: the message, and a log out button. Nothing else on the site works for them.
   It checks every few seconds and sends them home by itself the moment nothing is active any more. */
(function () {
  const app = document.getElementById('app');
  let csrf = '', timer = null, busy = false;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const when = (ts) => new Date(ts * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  function paint(d) {
    const card = el('section', 'restricted-card');
    card.append(el('div', 'restricted-icon', '\u26D4'));
    const conn = d.scope === 'connection';
    card.append(el('h1', '', conn ? 'This connection is restricted' : d.kind === 'site_ban' ? 'Your account is banned from the website' : 'Your account is restricted'));
    card.append(el('p', 'restricted-reason', d.reason || 'No reason was given.'));
    const rows = el('dl', 'restricted-rows');
    const add = (k, v) => { rows.append(el('dt', '', k), el('dd', '', v)); };
    add('Punishment ID', '#' + d.id);
    add('Status', d.status);
    add('Ends', d.until ? when(d.until) : 'Not set. Staff will decide');
    card.append(rows);
    card.append(el('p', 'restricted-note', d.auto
      ? 'Our systems restricted this because of unusual activity. Staff is reviewing this. You cannot appeal this, staff will make decisions accordingly.'
      : d.appeal
        ? 'You can appeal this in the official Rex Discord server: open a ticket, choose Appeal, and give your punishment ID #' + d.id + '.'
        : 'You cannot appeal this, staff will make decisions accordingly.'));
    const kids = [card];
    if (!conn) {
      const out = el('button', 'btn ghost', 'Log out'); out.type = 'button';
      out.addEventListener('click', async () => {
        out.disabled = true;
        try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } }); } catch (e) { /* the redirect below still happens */ }
        location.replace('/');
      });
      card.append(out);
    }
    app.replaceChildren(...kids);
  }

  async function check() {
    if (busy) return; busy = true;
    try {
      const res = await fetch('/api/restricted', { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 429) return;
      const d = await res.json();
      if (!d.restricted) { location.replace('/'); return; }
      csrf = d.csrf || csrf;
      paint(d);
    } catch (e) { /* try again next time */ } finally { busy = false; }
  }
  check();
  timer = setInterval(() => { if (!document.hidden) check(); }, 20000);
})();
