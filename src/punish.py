"""
Punishment IDs. Every punishment on the official server and the website gets an ID like  #aB3dE  (5 letters or numbers, upper and lower case count).

The bot pushes the ones it hands out (official-server cases, global warnings, server and account blacklists) and the website adds its own (support-chat
timeouts). People quote the ID in an appeal chat and Rex looks the case up here. Small punishments can be undone: the website queues an undo request, the bot
carries it out and confirms.

Keys (hot, kept in the Hub):
  pun:r:<id>   one punishment
  pun:u:<uid>  newest-first ids for one person (capped)
  pun:idx      newest-first ids overall (capped)
  pun:uq       undo requests waiting for the bot: [{id, by, why, at}]
"""
import re
import secrets
import time
from urllib.parse import parse_qs

import features
from schema import SNOWFLAKE, clean_str

H = features.H
ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
ID_RE = re.compile(r"^[A-Za-z0-9]{5}$")
KINDS = {"case": "Moderation action", "global_warn": "Global warning", "server_blacklist": "Server blacklist", "user_blacklist": "Account blacklist", "site_timeout": "Website timeout", "site_restrict": "Website restriction", "site_ban": "Website ban"}
# kinds (and, for cases, actions) Rex may undo by itself when an appeal looks sincere. Bans, kicks and blacklists always go to staff.
SMALL_CASE_ACTIONS = ("warn", "timeout", "mute", "note")
IDX_MAX = 3000
USER_MAX = 100
TTL = 400 * 86400
DAY = 86400


def new_id():
    return "".join(secrets.choice(ALPHABET) for _ in range(5))


def norm_id(text):
    """'#aB3dE', 'ab3de ' or 'id: #aB3dE' -> 'aB3dE' (case kept) or '' when it cannot be an ID."""
    t = str(text or "").strip()
    m = re.search(r"#([A-Za-z0-9]{5})(?![A-Za-z0-9])", t)
    if m:
        return m.group(1)
    t = t.lstrip("#").strip()
    return t if ID_RE.match(t) else ""


def is_small(p):
    k = p.get("kind")
    if k == "site_timeout":
        return True
    if k == "global_warn":
        return str(p.get("level") or "").lower() in ("low", "")
    if k == "case":
        return str(p.get("action") or "").lower().replace("⏳", "").strip().split(" ")[0] in SMALL_CASE_ACTIONS
    return False


def public(p):
    """What the chat and the owners may see about a punishment (never staff names)."""
    return {"id": p["id"], "kind": p.get("kind"), "label": KINDS.get(p.get("kind"), "Punishment"), "action": clean_str(p.get("action"), 40), "reason": clean_str(p.get("reason"), 300),
            "at": int(p.get("at") or 0), "status": p.get("status") or "active", "small": is_small(p), "gid": p.get("gid") or "", "gname": clean_str(p.get("gname"), 80)}


async def get(w, pid):
    return await w.store.get("pun:r:" + pid) if ID_RE.match(str(pid or "")) else None


async def save(w, p):
    await w.store.put("pun:r:" + p["id"], p, ttl=TTL)
    uid = p.get("uid")
    if uid:
        ids = await w.store.get("pun:u:" + uid) or []
        if p["id"] not in ids:
            ids.insert(0, p["id"])
            await w.store.put("pun:u:" + uid, ids[:USER_MAX], ttl=TTL)
    idx = await w.store.get("pun:idx") or []
    if p["id"] not in idx:
        idx.insert(0, p["id"])
        await w.store.put("pun:idx", idx[:IDX_MAX])


async def create_site(w, uid, name, kind, reason, by="rex", seconds=0, action=""):
    """A punishment made on the website itself (for example a support-chat timeout). Returns the new id."""
    for _ in range(8):
        pid = new_id()
        if not await get(w, pid):
            break
    now = int(time.time())
    p = {"id": pid, "kind": kind, "uid": str(uid), "name": clean_str(name, 60), "reason": clean_str(reason, 300), "by": clean_str(by, 40), "at": now,
         "until": now + int(seconds) if seconds else 0, "status": "active", "src": "site", "action": action or "timeout"}
    await save(w, p)
    return pid


async def mark(w, pid, status, how=""):
    p = await get(w, pid)
    if p and p.get("status") != status:
        p["status"] = status
        p["resolved"] = {"at": int(time.time()), "how": clean_str(how, 160)}
        await save(w, p)
    return p


async def recent_for(w, uid, days=30):
    """This person's punishments from the last N days (newest first)."""
    cut = int(time.time()) - days * DAY
    out = []
    for pid in (await w.store.get("pun:u:" + str(uid)) or [])[:USER_MAX]:
        p = await get(w, pid)
        if p and int(p.get("at") or 0) >= cut:
            out.append(p)
    return out


def owned_by(p, uid, admin_gids=()):
    """True when this person may appeal that punishment: it is theirs, or it is a server blacklist and they administer that server."""
    if str(p.get("uid")) == str(uid):
        return True
    if p.get("kind") == "server_blacklist" and str(p.get("gid")) in {str(g) for g in admin_gids}:
        return True
    return False


async def request_undo(w, pid, by, why):
    """Queue an undo for the bot (or finish it here for website punishments). Returns (ok, message)."""
    p = await get(w, pid)
    if not p:
        return False, "no such punishment"
    if p.get("status") != "active":
        return False, "already " + str(p.get("status"))
    if p.get("src") == "site":
        await mark(w, pid, "undone", "Lifted: " + clean_str(why, 100))
        return True, "site"
    q = [u for u in (await w.store.get("pun:uq") or []) if u["id"] != pid]
    q.append({"id": pid, "by": clean_str(by, 40), "why": clean_str(why, 160), "at": int(time.time())})
    await w.store.put("pun:uq", q[-100:])
    return True, "queued"


async def take_undos(w):
    return [{"id": u["id"], "by": u.get("by", ""), "why": u.get("why", "")} for u in (await w.store.get("pun:uq") or [])][:20]


def _clean(b, old):
    pid = str(b.get("id") or "")
    if not ID_RE.match(pid):
        raise ValueError("bad id")
    p = dict(old or {})
    kind = str(b.get("kind") or "")
    if kind not in KINDS:
        raise ValueError("bad kind")
    uid = str(b.get("uid") or "")
    gid = str(b.get("gid") or "")
    if kind != "server_blacklist" and not SNOWFLAKE.match(uid):
        raise ValueError("bad uid")
    if gid and not SNOWFLAKE.match(gid):
        raise ValueError("bad gid")
    p.update(id=pid, kind=kind, uid=uid if SNOWFLAKE.match(uid) else "", gid=gid, gname=clean_str(b.get("gname"), 100), name=clean_str(b.get("name"), 60),
             action=clean_str(b.get("action"), 40), reason=clean_str(b.get("reason"), 300), by=clean_str(b.get("by"), 40), level=clean_str(b.get("level"), 10),
             case=clean_str(b.get("case"), 20), src="bot")
    p["at"] = int(b.get("at") or old and old.get("at") or time.time())
    st = str(b.get("status") or "")
    p["status"] = st if st in ("active", "undone", "expired") else (p.get("status") or "active")
    return p


async def _bot_route(w, request, tail, method):
    HttpError, jr = H("HttpError"), H("json_response")
    if tail == ["sync"] and method == "POST":
        b = await w.read_json(request, 32 * 1024)
        done, dup = 0, []
        for it in (b.get("items") or [])[:25] if isinstance(b, dict) else []:
            old = await get(w, str(it.get("id") or ""))
            if old and old.get("src") == "site":
                dup.append(old["id"])                      # an ID already used by a website punishment: the bot picks another
                continue
            await save(w, _clean(it, old))
            done += 1
        return jr({"ok": True, "saved": done, "dup": dup})
    if tail == ["ack"] and method == "POST":
        b = await w.read_json(request, 2048)
        pid = str(b.get("id") or "")
        q = [u for u in (await w.store.get("pun:uq") or []) if u["id"] != pid]
        await w.store.put("pun:uq", q)
        if b.get("ok"):
            await mark(w, pid, "undone", clean_str(b.get("note"), 160) or "Undone by Rex")
        return jr({"ok": True})
    raise HttpError(404, "not_found", "Unknown punishment route.")


async def _owner_route(w, request, url, path, method, session):
    HttpError, jr = H("HttpError"), H("json_response")
    if method == "GET":
        q = clean_str((parse_qs(url.query).get("q") or [""])[0], 60).lstrip("#").strip()
        rows = []
        if q and ID_RE.match(q):
            p = await get(w, q)
            rows = [p] if p else []
        elif q and SNOWFLAKE.match(q):
            rows = await recent_for(w, q, 3650)
        else:
            for pid in (await w.store.get("pun:idx") or [])[:150]:
                p = await get(w, pid)
                if p and (not q or q.lower() in (str(p.get("name", "")) + " " + str(p.get("reason", ""))).lower()):
                    rows.append(p)
        return jr({"rows": [dict(public(p), uid=p.get("uid"), name=p.get("name"), by=p.get("by"), src=p.get("src"), resolved=p.get("resolved")) for p in rows[:150]],
                   "queued": [u["id"] for u in (await w.store.get("pun:uq") or [])]})
    w.check_mutation(request, url, session)
    b = await w.read_json(request, 1024)
    if b.get("op") == "undo":
        pid = norm_id(b.get("id"))
        ok, msg = await request_undo(w, pid, session["user"]["name"], "Undone by an owner")
        if not ok:
            raise HttpError(400, "bad_request", "Could not undo that: %s." % msg)
        await w.audit(session, "punishments", "Undid punishment #%s" % pid)
        return jr({"ok": True, "queued": msg == "queued"})
    raise HttpError(400, "bad_request", "Unknown action.")


def _guard(fn, name):
    async def run(*a, **k):
        HttpError = H("HttpError")
        try:
            return await fn(*a, **k)
        except HttpError:
            raise
        except (ValueError, TypeError, KeyError, AttributeError):
            raise HttpError(400, "bad_request", "That request was not valid.")
        except Exception as err:
            print("punish %s crashed:" % name, type(err).__name__, str(err)[:300])
            raise HttpError(500, "punish_error", "Punishment error in %s: %s" % (name, type(err).__name__))
    return run


bot_route = _guard(_bot_route, "bot_route")
owner_route = _guard(_owner_route, "owner_route")
