"""What Rex AI may know and do inside the support chat (Stage 3).

Access rule: the owner sees everything; a server admin sees only the servers they administer (and the punishments in them);
everyone else sees nothing about servers. Every number the AI shows in a table/chart/slider is built HERE from real data,
never typed by the model, so it cannot invent facts. Changes are proposed by the AI but only applied here, after the person
confirms, and only through the same validation the settings page uses.
"""
import json
import re
import secrets
import time

import features
import punish
from schema import index_schema, validate_value, tier_active, clean_str, TIERS

H = features.H
SHOWS = ("servers", "tiers", "bans", "members", "tier_chart")
MAX_BLOCK_ROWS = 15


def _words(text):
    return {w for w in re.findall(r"[a-z]{3,}", str(text or "").lower())}


async def servers_for(w, session):
    """[(gid, guild_record)] the person may see: owner = every synced server, else servers they administer that Rex is in."""
    out = []
    if w.owner_mode(session):
        index = await w.store.get("bot:guilds") or {}
        for gid in sorted(index, key=lambda g: -int(index[g].get("m") or 0))[:40]:
            rec = await w.store.get("guild:" + gid)
            if rec:
                out.append((gid, rec))
        return out
    for g in (session.get("guilds") or [])[:60]:
        if not (g.get("admin") or g.get("owner")):
            continue
        rec = await w.store.get("guild:" + g["id"])
        if rec:
            out.append((g["id"], rec))
    return out


def tier_text(rec):
    parts = []
    for n in TIERS[1:]:
        t = (rec.get("tiers") or {}).get(n) or {}
        if t.get("active"):
            exp = t.get("expires")
            parts.append(n.title() + (" (until %s)" % time.strftime("%d %b %Y", time.gmtime(exp)) if exp else " (no end date)") + (" inherited" if t.get("inherited") else ""))
    return ", ".join(parts) or "Free only"


def pick_target(servers, text, transcript):
    """The server the person is talking about. Only THEIR words count (Rex's own messages list every server), newest first;
    a small typo in a name still counts. Falls back to their only server."""
    import difflib
    said = [str(text or "")] + [str(m.get("text", "")) for m in reversed(transcript or []) if m.get("f", "u") == "u"][:5]
    for blob in said:
        blob = blob.lower()
        for gid, rec in servers:
            name = str(rec.get("name") or "").lower().strip()
            if len(name) >= 3 and name in blob:
                return gid, rec
        words = re.findall(r"[a-z0-9']+", blob)[-80:]
        for gid, rec in servers:
            name = re.sub(r"[^a-z0-9' ]+", " ", str(rec.get("name") or "").lower()).split()
            if not name or len("".join(name)) < 5:
                continue
            n = len(name)
            for i in range(len(words) - n + 1):
                if difflib.SequenceMatcher(None, " ".join(words[i:i + n]), " ".join(name)).ratio() >= 0.86:
                    return gid, rec
    if len(servers) == 1:
        return servers[0]
    return None


def setting_matches(schema, text, limit=3):
    idx = index_schema(schema)
    want = _words(text) - {"the", "and", "for", "what", "how", "can", "you", "make", "set", "change", "turn", "please", "want", "would", "like", "does", "this", "that", "with", "have", "rex", "server"}
    scored = []
    for key, s in idx.items():
        hay = _words(" ".join((key.replace(".", " ").replace("_", " "), s.get("label", ""), s.get("description", ""))))
        label = _words(s.get("label", "") + " " + key.replace(".", " ").replace("_", " "))
        score = 3 * len(want & label) + len(want & hay)
        if score >= 3:
            scored.append((score, key))
    scored.sort(reverse=True)
    return [idx[k] for _, k in scored[:limit]]


def describe_setting(spec, current):
    d = {"key": spec["key"], "label": spec.get("label", ""), "about": clean_str(spec.get("description"), 260), "type": spec["type"],
         "needs": spec.get("tier", "free"), "current": current}
    if spec["type"] == "number":
        d["min"], d["max"] = spec.get("min", 0), spec.get("max", 10**9)
    if spec["type"] == "select":
        d["options"] = [{"value": o["value"], "label": o.get("label", "")} for o in spec.get("options", [])][:12]
    return d


async def bans_for(w, session, servers):
    """Active punishments the person may look at: owner = all, admin = ones in servers they administer."""
    owner = w.owner_mode(session)
    admin = {gid for gid, _ in servers}
    out = []
    for pid in (await w.store.get("pun:idx") or [])[:400]:
        p = await punish.get(w, pid)
        if not p or (p.get("status") or "active") != "active":
            continue
        kind, action = p.get("kind"), str(p.get("action") or "").lower()
        if not (kind in ("server_blacklist", "user_blacklist") or "ban" in action):
            continue
        if not owner and (str(p.get("gid") or "") not in admin or kind == "user_blacklist"):
            continue
        out.append(p)
        if len(out) >= MAX_BLOCK_ROWS:
            break
    return out


async def gather(w, session, text, transcript, prefer=None):
    """Everything the AI is allowed to know for this message. Returns (facts_text, ctx) - ctx is kept to build blocks/actions."""
    owner = w.owner_mode(session)
    servers = await servers_for(w, session)
    ctx = {"owner": owner, "servers": servers, "target": None, "setting": None, "bans": [], "schema": None}
    lines = []
    if not servers:
        lines.append("ACCESS: this person manages no server that Rex is in, so you know nothing about any server, tier or ban. Do not guess; say you can only see servers they manage.")
        return "\n".join(lines), ctx
    lines.append("ACCESS: " + ("OWNER - may see every server and punishment." if owner else "SERVER ADMIN - may only see the servers listed here; never discuss other servers or people."))
    if owner:
        index = await w.store.get("bot:guilds") or {}
        counts = {n: sum(1 for v in index.values() if v.get("t") == n) for n in TIERS}
        lines.append("Rex is in %d servers. By highest tier: %s." % (len(index), ", ".join("%s %d" % (n, c) for n, c in counts.items())))
    lines.append("Servers (name | members | tiers):")
    for gid, rec in servers[:20]:
        lines.append("- %s | %s | %s" % (rec.get("name"), rec.get("member_count", 0), tier_text(rec)))
    tgt = pick_target(servers, text, transcript)
    if not tgt and prefer:
        tgt = next(((g, r) for g, r in servers if g == prefer), None)       # still talking about the same server as before
    if tgt:
        ctx["target"] = tgt
        lines.append("The server they are talking about: " + str(tgt[1].get("name")) + ".")
    elif len(servers) > 1:
        lines.append("They manage several servers and did not say which one: ask which, before changing anything.")
    bans = await bans_for(w, session, servers)
    ctx["bans"] = bans
    if bans:
        lines.append("Active bans/blacklists you may mention (id | kind | server | reason):")
        for p in bans[:10]:
            pub = punish.public(p)
            lines.append("- #%s | %s | %s | %s" % (pub["id"], pub["action"] or pub["label"], pub["gname"] or "-", pub["reason"][:80]))
    schema = await w.get_schema()
    ctx["schema"] = schema
    if schema:
        found = setting_matches(schema, text + " " + " ".join(str(m.get("text", "")) for m in (transcript or [])[-4:]))
        if found:
            vals = (ctx["target"][1].get("values") if ctx["target"] else None) or {}
            ctx["setting"] = found[0]
            lines.append("Matching settings (JSON; 'current' is for their server):")
            for s in found:
                lines.append(json.dumps(describe_setting(s, vals.get(s["key"])), ensure_ascii=False)[:600])
    return "\n".join(lines)[:5000], ctx


def _yn(b):
    return "Yes" if b else "No"


def pick_server_block(ctx):
    """A dropdown of the servers this person may use. Returns (block, labels) - the labels are what the chat remembers for 'sel:<n>'."""
    names = [str(r.get("name"))[:40] for _, r in (ctx.get("servers") or [])[:25]]
    if len(names) < 2:
        return None, []
    return {"t": "select", "title": "Which server?", "options": names}, names


def open_block(ctx, key):
    """A button to the dashboard page that holds a setting (only for a server they can reach)."""
    tgt = ctx.get("target")
    if not tgt or not ctx.get("schema"):
        return None
    for sec in ctx["schema"].get("sections", []):
        if any(s.get("key") == key for s in sec.get("settings", [])):
            return {"t": "links", "items": [["Open " + str(sec.get("name") or "the page")[:30], "/server?id=%s#%s" % (tgt[0], sec.get("id"))]]}
    return None


def build_blocks(show, ctx, setting_key=None, spec=None, current=None):
    """Tables, bars and sliders made from real data only."""
    servers = ctx.get("servers") or []
    out = []
    if show == "servers" and servers:
        out.append({"t": "table", "title": "Your servers", "cols": ["Server", "Members", "Tier"],
                    "rows": [[str(r.get("name"))[:28], str(r.get("member_count", 0)), tier_text(r).split(" (")[0] if "," not in tier_text(r) else tier_text(r)[:30]] for _, r in servers[:MAX_BLOCK_ROWS]]})
    elif show == "tiers" and servers:
        rows = []
        for _, r in servers[:MAX_BLOCK_ROWS]:
            t = r.get("tiers") or {}
            rows.append([str(r.get("name"))[:24]] + [("✓" if (t.get(n) or {}).get("active") else "–") for n in TIERS[1:]])
        out.append({"t": "table", "title": "Tier status", "cols": ["Server", "Premium", "Priority", "Ultra"], "rows": rows})
    elif show == "members" and servers:
        out.append({"t": "bars", "title": "Members per server", "unit": "", "items": [[str(r.get("name"))[:22], int(r.get("member_count") or 0)] for _, r in servers[:8]]})
    elif show == "tier_chart" and ctx.get("owner") and servers:
        counts = {n: 0 for n in TIERS}
        for _, r in servers:
            for n in reversed(TIERS):
                if n == "free" or (r.get("tiers") or {}).get(n, {}).get("active"):
                    counts[n] += 1
                    break
        out.append({"t": "bars", "title": "Servers by highest tier", "unit": "", "items": [[n.title(), c] for n, c in counts.items()]})
    elif show == "bans" and ctx.get("bans"):
        rows = []
        for p in ctx["bans"][:MAX_BLOCK_ROWS]:
            pub = punish.public(p)
            rows.append(["#" + pub["id"], (pub["action"] or pub["label"])[:18], (pub["gname"] or "-")[:18], pub["reason"][:34]])
        out.append({"t": "table", "title": "Active bans and blacklists", "cols": ["ID", "Type", "Server", "Reason"], "rows": rows})
    elif show == "slider" and spec:
        if spec["type"] == "number":
            lo, hi = int(spec.get("min", 0)), int(spec.get("max", 10))
            if hi - lo <= 20 and hi > lo:
                cur = current if isinstance(current, int) and lo <= current <= hi else lo
                out.append({"t": "slider", "key": spec["key"], "label": spec.get("label", ""), "min": lo, "max": hi, "step": 1, "value": cur})
        elif spec["type"] == "select":
            opts = spec.get("options", [])[:8]
            if len(opts) >= 2:
                idx = next((i for i, o in enumerate(opts) if o["value"] == current), 0)
                out.append({"t": "slider", "key": spec["key"], "label": spec.get("label", ""), "min": 0, "max": len(opts) - 1, "step": 1, "value": idx,
                            "names": [str(o.get("label") or o["value"])[:16] for o in opts]})
    return out


def prepare_action(w, session, ctx, spec_key, raw):
    """Validate a change the AI proposed. Returns ({gid,key,value,label,gname,shown}, "") or (None, reason)."""
    if not ctx.get("target"):
        return None, "Which server do you mean?"
    gid, rec = ctx["target"]
    return validate_change(w, session, gid, rec, spec_key, raw, ctx.get("schema"))


def validate_change(w, session, gid, rec, key, raw, schema=None):
    if not schema:
        return None, "Rex hasn't sent its settings list yet."
    idx = index_schema(schema)
    spec = idx.get(key)
    if not spec:
        return None, "That isn't one of my settings."
    if spec["type"] not in ("toggle", "number", "select", "text"):
        return None, "That one is easier to set on the dashboard."
    try:
        access = w.guild_access(session, gid)
    except Exception:
        return None, "You don't have access to that server."
    if not w.owner_mode(session) and not tier_active(rec, spec.get("tier", "free")):
        return None, "%s needs Rex %s on that server." % (spec.get("label"), str(spec.get("tier")).title())
    if spec.get("perm") == "admin" and not access["admin"]:
        return None, "That setting needs the Administrator permission."
    if spec["type"] == "select" and isinstance(raw, str) and not any(raw == o["value"] for o in spec.get("options", [])):
        for o in spec.get("options", []):
            if raw.lower() == str(o.get("label", "")).lower():
                raw = o["value"]
    try:
        value = validate_value(spec, raw, rec)
    except ValueError as e:
        return None, str(e)
    if (rec.get("values") or {}).get(key) == value:
        return None, "That's already how it's set."
    shown = ("on" if value else "off") if spec["type"] == "toggle" else next((str(o.get("label") or o["value"]) for o in spec.get("options", []) if o["value"] == value), str(value)) if spec["type"] == "select" else str(value)[:60]
    return {"gid": gid, "gname": rec.get("name"), "key": key, "value": value, "label": spec.get("label"), "shown": shown}, ""


async def queue_change(w, session, pend):
    """Queue an approved change for the bot, the same way the settings page does. Returns (ok, message)."""
    gid = pend["gid"]
    rec = await w.store.get("guild:" + gid)
    if not rec:
        return False, "Rex isn't in that server any more."
    pend2, why = validate_change(w, session, gid, rec, pend["key"], pend["value"], await w.get_schema())
    if not pend2:
        return False, why or "That change isn't possible any more."
    import verify
    if await verify.needs_check(w, session, [pend["key"]]):
        return False, "verify"
    t = H("now")()
    queue = await w.store.get("q:all") or {}
    entries = [e for e in queue.get(gid, []) if t - e["ts"] < 24 * 3600]
    if len(entries) >= 10:
        return False, "Several changes are already waiting for Rex. Try again shortly."
    user = session["user"]
    entries.append({"id": secrets.token_hex(6), "ts": t, "by": user["id"], "byname": user["name"], "changes": {pend["key"]: pend2["value"]}, "silent": False, "om": bool(w.owner_mode(session))})
    queue[gid] = entries
    await w.store.put("q:all", queue)
    return True, "Done. I've sent **%s → %s** to Rex for **%s**. It applies in a few seconds." % (pend["label"], pend["shown"], pend["gname"])
