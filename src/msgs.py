"""Messages tab: every message Rex sends, editable per server, kept on the website.

'msgs:<gid>' -> {"custom": {name: {group, content, embeds}}, "over": {key: {content, embeds}}}
Premade messages come from the bot's catalogue ('msgcat': key, name, group, content, embeds, vars, sensitive) and can be edited but not emptied.
A custom message called 'rules' makes the variable {rules_msg}, which inserts that message (text and embeds) anywhere.
"""
import re

NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,15}$")
MAX_CUSTOM = 50
HEX = re.compile(r"^#?[0-9a-fA-F]{6}$")


def _s(v, n):
    return str(v if v is not None else "").replace("\x00", "")[:n]


def clean_embeds(raw):
    out = []
    for e in (raw or [])[:5]:
        if not isinstance(e, dict):
            continue
        item = {"title": _s(e.get("title"), 256), "description": _s(e.get("description"), 4000), "footer": _s(e.get("footer"), 2048)}
        col = _s(e.get("color"), 7)
        item["color"] = col.lstrip("#").lower() if HEX.match(col) else ""
        for k in ("image", "thumbnail"):
            u = _s(e.get(k), 500)
            item[k] = u if re.match(r"^https://[^\s<>\"']{4,500}$", u) else ""
        if any(item[k] for k in ("title", "description", "image", "footer")):
            out.append(item)
    return out


async def _index(w, gid, has):
    """Which servers have edited messages: Rex keeps those servers' copies fresh."""
    idx = await w.store.get("msgidx") or {}
    cur = set(idx.get("g", []))
    (cur.add if has else cur.discard)(gid)
    if cur != set(idx.get("g", [])):
        await w.store.put("msgidx", {"g": sorted(cur)})


# Parts of a built-in message that carry the Rex name ("Rex Ultra · Channel Deleted", "… · Rex Guardian") are Bot Branding, which belongs to Rex Ultra.
BRAND = re.compile(r"\bRex\b")
BRAND_DESC = re.compile(r"\bRex (Ultra|Priority|Guardian|Premium|Recovery)\b")


def branded(base):
    """[(embed index, field)] of a catalogue message that are Rex branding."""
    out = []
    for i, e in enumerate((base or {}).get("embeds") or []):
        for f in ("title", "footer"):
            if BRAND.search(e.get(f) or ""):
                out.append((i, f))
        if BRAND_DESC.search(e.get("description") or ""):
            out.append((i, "description"))
    return out


BRAND_LINE = re.compile(r"\*\*Rex [A-Z][a-z]+[^*\n]*\*\*|\bRex (Ultra|Priority|Guardian|Premium|Recovery)\b")


def branded_lines(base):
    """Lines of a catalogue message's plain text that carry a Rex product name ("**Rex Guardian** - ...")."""
    return [ln for ln in ((base or {}).get("content") or "").split("\n") if BRAND_LINE.search(ln)]


def _keep_lines(base, text):
    """Put the branded lines back where they were taken out or reworded (same position when there is one, else at the end)."""
    want = branded_lines(base)
    if not want:
        return text
    lines = (text or "").split("\n")
    orig = ((base or {}).get("content") or "").split("\n")
    for ln in want:
        if ln in lines:
            continue
        at = orig.index(ln)
        if at < len(lines) and BRAND_LINE.search(lines[at]):
            lines[at] = ln                      # reworded: restore it
        elif at < len(lines) and not lines[at].strip():
            lines[at] = ln
        else:
            lines.insert(min(at, len(lines)), ln)
    return "\n".join(lines)[:2000]


def enforce(base, entry, ultra):
    """Without Rex Ultra the branded parts always come back to the original text."""
    if ultra or not entry:
        return entry
    entry = {**entry, "content": _keep_lines(base, entry.get("content") or "")}
    entry = {**entry, "embeds": [dict(e) for e in entry.get("embeds") or []]}
    for i, f in branded(base):
        if i < len(entry["embeds"]):
            entry["embeds"][i][f] = (base["embeds"][i].get(f) or "")
    return entry


async def tier_of(w, gid):
    return ((await w.store.get("bot:guilds") or {}).get(gid) or {}).get("t", "free")


async def effective(w, gid):
    """What Rex should use for this server: the saved edits, with branding put back when the server is not Ultra."""
    d = await doc(w, gid)
    if await tier_of(w, gid) == "ultra":
        return d
    cat = {i.get("key"): i for i in await catalogue(w)}
    over = {k: enforce(cat.get(k), v, False) for k, v in d["over"].items()}
    return {"custom": d["custom"], "over": over}


async def doc(w, gid):
    d = await w.store.get("msgs:" + gid) or {}
    return {"custom": d.get("custom") or {}, "over": d.get("over") or {}}


async def catalogue(w):
    return (await w.store.get("msgcat") or {}).get("items", [])


async def listing(w, gid):
    d = await doc(w, gid)
    cat = await catalogue(w)
    ultra = await tier_of(w, gid) == "ultra"
    bykey = {i.get("key"): i for i in cat}
    d["over"] = {k: enforce(bykey.get(k), v, ultra) for k, v in d["over"].items()}
    return {"premade": cat, "over": d["over"], "brand_locked": (not ultra), "brand": {i["key"]: [list(x) for x in branded(i)] for i in cat if branded(i)}, "brand_lines": {i["key"]: branded_lines(i) for i in cat if branded_lines(i)},
            "custom": [{"name": n, **v} for n, v in sorted(d["custom"].items())], "max_custom": MAX_CUSTOM}


async def sensitive(w, key):
    for i in await catalogue(w):
        if i.get("key") == key:
            return bool(i.get("sensitive"))
    return False


async def save_premade(w, gid, raw):
    key = _s(raw.get("key"), 40)
    base = next((i for i in await catalogue(w) if i.get("key") == key), None)
    if not base:
        return {"ok": False, "error": "Unknown message."}
    d = await doc(w, gid)
    if raw.get("reset"):
        d["over"].pop(key, None)
    else:
        content, embeds = _s(raw.get("content"), 2000), clean_embeds(raw.get("embeds"))
        if not content.strip() and not embeds:
            return {"ok": False, "error": "A built-in message can't be empty."}
        d["over"][key] = enforce(base, {"content": content, "embeds": embeds}, await tier_of(w, gid) == "ultra")
    await w.store.put("msgs:" + gid, d)
    await _index(w, gid, bool(d["over"] or d["custom"]))
    return {"ok": True}


async def save_custom(w, gid, raw, new):
    name = _s(raw.get("name"), 20).strip().lower().replace(" ", "_")
    if name.endswith("_msg"):
        name = name[:-4]
    if not NAME_RE.match(name):
        return {"ok": False, "error": "Names start with a letter and use a-z, 0-9 and _ (max 16)."}
    d = await doc(w, gid)
    if new and name in d["custom"]:
        return {"ok": False, "error": "You already have a message with that name."}
    if new and len(d["custom"]) >= MAX_CUSTOM:
        return {"ok": False, "error": f"You can have up to {MAX_CUSTOM} custom messages."}
    if not new and name not in d["custom"]:
        return {"ok": False, "error": "Message not found."}
    content, embeds = _s(raw.get("content"), 2000), clean_embeds(raw.get("embeds"))
    if not content.strip() and not embeds:
        return {"ok": False, "error": "Add some text or an embed."}
    d["custom"][name] = {"group": _s(raw.get("group"), 30).strip(), "content": content, "embeds": embeds}
    await w.store.put("msgs:" + gid, d)
    await _index(w, gid, True)
    return {"ok": True, "name": name, "var": name + "_msg"}


async def remove_custom(w, gid, name):
    d = await doc(w, gid)
    if name not in d["custom"]:
        return {"ok": False, "error": "Message not found."}
    del d["custom"][name]
    await w.store.put("msgs:" + gid, d)
    await _index(w, gid, bool(d["over"] or d["custom"]))
    return {"ok": True}
