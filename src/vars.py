"""Server variables (BotGhost-style data storage). Values live on the website, not in the bot's files.

Definitions: 'vars:<gid>' -> {name: {type, group, default, desc}}   (type: user | server | channel)
Values:      'varv:<gid>:<name>' -> {scope_id: value}  (server variables use scope '_')
Built-in catalogue (name, category, description) is posted by the bot into 'varcat' and shown read-only.
No secrets are stored: values are short public text only.
"""
import re

LIMITS = {"free": 10, "premium": 25, "priority": 100, "ultra": 0}   # 0 = unlimited
TYPES = ("user", "server", "channel")
NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,19}$")
MAX_VALUE = 500
MAX_ENTRIES = 2000
BLOCKED = re.compile(r"(password|token|secret|email|e-mail|ip_?addr|^ip$)", re.I)


def limit_for(tier):
    return LIMITS.get(tier or "free", 10)


def _clip(v, n):
    return str(v if v is not None else "").replace("\x00", "")[:n]


async def get_defs(w, gid):
    return await w.store.get("vars:" + gid) or {}


async def catalogue(w):
    return await w.store.get("varcat") or {"items": []}


async def listing(w, gid, tier):
    defs = await get_defs(w, gid)
    cat = await catalogue(w)
    lim = limit_for(tier)
    rows = [{"name": n, **d} for n, d in sorted(defs.items())]
    return {"items": rows, "limit": lim, "used": len(rows), "tier": tier or "free", "builtin": cat.get("items", [])}


def _reserved(cat_items, name):
    return any(i.get("name") == name for i in cat_items)


async def create(w, gid, tier, raw):
    name = _clip(raw.get("name"), 40).strip().lower().replace(" ", "_")
    typ = _clip(raw.get("type"), 10)
    if typ not in TYPES:
        return {"ok": False, "error": "Pick a type: per person, per server or per channel."}
    if not NAME_RE.match(name):
        return {"ok": False, "error": "Names start with a letter and use only a-z, 0-9 and _ (max 20)."}
    if name.endswith("_msg"):
        return {"ok": False, "error": "Names ending in _msg are kept for custom messages."}
    if BLOCKED.search(name):
        return {"ok": False, "error": "Rex doesn't store sensitive data like passwords, tokens, emails or IP addresses."}
    cat = (await catalogue(w)).get("items", [])
    if _reserved(cat, name):
        return {"ok": False, "error": "That name is already a built-in variable."}
    defs = await get_defs(w, gid)
    if name in defs:
        return {"ok": False, "error": "You already have a variable with that name."}
    lim = limit_for(tier)
    if lim and len(defs) >= lim:
        return {"ok": False, "error": f"This server's plan allows {lim} variables. Upgrade for more.", "limit": True}
    defs[name] = {"type": typ, "group": _clip(raw.get("group"), 30).strip(), "default": _clip(raw.get("default"), MAX_VALUE),
                  "desc": _clip(raw.get("desc"), 120)}
    await w.store.put("vars:" + gid, defs)
    return {"ok": True, "name": name}


async def update(w, gid, raw):
    name = _clip(raw.get("name"), 30)
    defs = await get_defs(w, gid)
    if name not in defs:
        return {"ok": False, "error": "Variable not found."}
    d = defs[name]
    for k, n in (("group", 30), ("default", MAX_VALUE), ("desc", 120)):
        if k in raw:
            d[k] = _clip(raw.get(k), n).strip() if k != "default" else _clip(raw.get(k), n)
    await w.store.put("vars:" + gid, defs)
    return {"ok": True}


async def remove(w, gid, name):
    defs = await get_defs(w, gid)
    if name not in defs:
        return {"ok": False, "error": "Variable not found."}
    del defs[name]
    await w.store.put("vars:" + gid, defs)
    await w.store.delete("varv:" + gid + ":" + name)
    return {"ok": True}


# ---- bot side
async def bot_get(w, gid):
    """Everything the bot needs for one server: definitions and all stored values."""
    defs = await get_defs(w, gid)
    vals = {}
    for n in defs:
        v = await w.store.get("varv:" + gid + ":" + n)
        if v:
            vals[n] = v
    return {"defs": defs, "values": vals}


async def bot_set(w, gid, items):
    """items: [{name, scope, value}] (value None deletes). Unknown names are ignored."""
    defs = await get_defs(w, gid)
    by = {}
    for it in (items or [])[:200]:
        n = _clip(it.get("name"), 30)
        if n in defs:
            by.setdefault(n, []).append(it)
    done = 0
    for n, its in by.items():
        key = "varv:" + gid + ":" + n
        cur = await w.store.get(key) or {}
        for it in its:
            scope = "_" if defs[n]["type"] == "server" else re.sub(r"[^0-9]", "", _clip(it.get("scope"), 24))
            if not scope and defs[n]["type"] != "server":
                continue
            if it.get("value") is None:
                cur.pop(scope, None)
            elif scope in cur or len(cur) < MAX_ENTRIES:
                cur[scope] = _clip(it.get("value"), MAX_VALUE)
            done += 1
        await w.store.put(key, cur)
    return {"ok": True, "set": done}
