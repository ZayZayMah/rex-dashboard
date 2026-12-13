"""Webhook messages (Ultra, under Bot Branding): a named sender with its own picture that posts a custom message into a channel.

'hooks:<gid>' -> {id: {name, avatar, channel, message}}   (message = name of a custom message from the Messages tab)
Sending is done by the bot (it makes the webhook in the channel and posts); the site queues a 'webhook_send' request.
"""
import re
import secrets

MAX_HOOKS = 10
SNOW = re.compile(r"^\d{15,25}$")
URL = re.compile(r"^https://[^\s<>\"']{4,500}$")


def _s(v, n):
    return str(v if v is not None else "").replace("\x00", "").strip()[:n]


async def listing(w, gid):
    return {"items": [{"id": k, **v} for k, v in sorted((await w.store.get("hooks:" + gid) or {}).items())], "max": MAX_HOOKS}


def clean(raw):
    name = _s(raw.get("name"), 80)
    if len(name) < 2:
        return None, "Give the sender a name (2 to 80 characters)."
    if re.search(r"(?i)discord|clyde", name):
        return None, "Discord does not allow 'discord' or 'clyde' in a webhook name."
    avatar = _s(raw.get("avatar"), 500)
    if avatar and not URL.match(avatar):
        return None, "The picture must be an https link or an upload."
    channel = _s(raw.get("channel"), 25)
    if not SNOW.match(channel):
        return None, "Pick a channel."
    return {"name": name, "avatar": avatar, "channel": channel, "message": _s(raw.get("message"), 20)}, None


async def save(w, gid, raw, new):
    data = await w.store.get("hooks:" + gid) or {}
    item, err = clean(raw)
    if err:
        return {"ok": False, "error": err}
    hid = _s(raw.get("id"), 12)
    if new:
        if len(data) >= MAX_HOOKS:
            return {"ok": False, "error": f"You can have up to {MAX_HOOKS} webhook senders."}
        hid = secrets.token_hex(4)
    elif hid not in data:
        return {"ok": False, "error": "Not found."}
    msgs = (await w.store.get("msgs:" + gid) or {}).get("custom") or {}
    if item["message"] and item["message"] not in msgs:
        return {"ok": False, "error": "Pick a message from the Messages tab (make one there first)."}
    data[hid] = item
    await w.store.put("hooks:" + gid, data)
    return {"ok": True, "id": hid}


async def remove(w, gid, hid):
    data = await w.store.get("hooks:" + gid) or {}
    if hid not in data:
        return {"ok": False, "error": "Not found."}
    del data[hid]
    await w.store.put("hooks:" + gid, data)
    return {"ok": True}
