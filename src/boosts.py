"""
Boost transactions (official server). The bot is the source of truth for rewards; it pushes every change here so owners can see them.

 * Owners can give a boost a better tier FOREVER (queued as an "upgrade" the bot applies and confirms).
 * This store is also where payment transactions will live later (kind "payment"); nothing here takes money.

Keys (hot, kept in the Hub):
  boost:tx:<id>   one transaction
  boost:idx       newest-first list of ids (capped)
  boost:upq       upgrades waiting for the bot: [{id, tier, by, at}]
"""
import time

import features
from schema import SNOWFLAKE, clean_str

H = features.H
TIERS = ("premium", "priority", "ultra")
RANK = {"premium": 1, "priority": 2, "ultra": 3}
IDX_MAX = 3000
TTL = 400 * 86400


def _txn_id(v):
    v = str(v or "")
    ok = 4 <= len(v) <= 30 and all(c.isalnum() or c == "-" for c in v)
    if not ok:
        raise ValueError("bad id")
    return v


def _clean(b, old):
    """Bot-sent fields only. Never an email address (the bot keeps that itself)."""
    t = dict(old or {})
    t["id"] = _txn_id(b.get("id"))
    t["kind"] = "boost"
    uid = str(b.get("uid") or "")
    if not SNOWFLAKE.match(uid):
        raise ValueError("bad uid")
    t["uid"] = uid
    t["name"] = clean_str(b.get("name"), 60)
    t["boosts"] = max(1, min(int(b.get("boosts") or 1), 3))
    tier = str(b.get("tier") or "")
    t["tier"] = tier if tier in TIERS else "premium"
    t["status"] = clean_str(b.get("status"), 20) or "pending"
    t["gid"] = clean_str(b.get("gid"), 25)
    t["gname"] = clean_str(b.get("gname"), 100)
    t["at"] = clean_str(b.get("at"), 40)
    t["exp"] = clean_str(b.get("exp"), 40)
    t["permanent"] = bool(b.get("permanent"))
    t["emailed"] = bool(b.get("emailed"))
    t["warned"] = bool(b.get("warned"))
    t["merged_from"] = [clean_str(x, 30) for x in (b.get("merged_from") or [])][:5]
    t["history"] = [{"t": clean_str(x.get("t"), 40), "e": clean_str(x.get("e"), 160)} for x in (b.get("history") or []) if isinstance(x, dict)][-30:]
    t["seen"] = int(time.time())
    return t


async def _put(w, t):
    await w.store.put("boost:tx:" + t["id"], t, ttl=TTL)
    idx = await w.store.get("boost:idx") or []
    if t["id"] not in idx:
        idx.insert(0, t["id"])
        await w.store.put("boost:idx", idx[:IDX_MAX])


async def take_upgrades(w):
    return [{"id": u["id"], "tier": u["tier"]} for u in (await w.store.get("boost:upq") or [])][:20]


async def _bot_route(w, request, tail, method):
    HttpError, jr = H("HttpError"), H("json_response")
    if tail == ["txn"] and method == "POST":
        b = await w.read_json(request, 8 * 1024)
        if not isinstance(b, dict):
            raise HttpError(400, "bad_request", "Expected an object.")
        old = await w.store.get("boost:tx:" + _txn_id(b.get("id")))
        await _put(w, _clean(b, old))
        return jr({"ok": True})
    if tail == ["ack"] and method == "POST":
        b = await w.read_json(request, 2048)
        done = {str(x) for x in (b.get("ids") or [])}
        q = [u for u in (await w.store.get("boost:upq") or []) if u["id"] not in done]
        await w.store.put("boost:upq", q)
        return jr({"ok": True})
    raise HttpError(404, "not_found", "Unknown boost route.")


async def _owner_route(w, request, url, path, method, session):
    HttpError, jr = H("HttpError"), H("json_response")
    if method == "GET":
        ids = (await w.store.get("boost:idx") or [])[:300]
        rows = []
        for i in ids:
            t = await w.store.get("boost:tx:" + i)
            if t:
                rows.append(t)
        q = await w.store.get("boost:upq") or []
        return jr({"rows": rows, "queued": [u["id"] for u in q], "counts": {"total": len(ids)}})
    w.check_mutation(request, url, session)
    b = await w.read_json(request, 1024)
    if b.get("op") == "upgrade":
        tid, tier = _txn_id(b.get("id")), str(b.get("tier") or "")
        if tier not in TIERS:
            raise HttpError(400, "bad_request", "Pick Premium, Priority or Ultra.")
        t = await w.store.get("boost:tx:" + tid)
        if not t:
            raise HttpError(404, "not_found", "Transaction not found.")
        if RANK[tier] <= RANK.get(t.get("tier"), 1) and t.get("permanent"):
            raise HttpError(400, "bad_request", "That boost already has that tier or better, forever.")
        q = [u for u in (await w.store.get("boost:upq") or []) if u["id"] != tid]
        q.append({"id": tid, "tier": tier, "by": session["user"]["id"], "at": int(time.time())})
        await w.store.put("boost:upq", q)
        await w.audit(session, "boosts", "Gave transaction %s %s forever" % (tid, tier))
        return jr({"ok": True, "queued": True})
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
            print("boosts %s crashed:" % name, type(err).__name__, str(err)[:300])
            raise HttpError(500, "boost_error", "Boost error in %s: %s" % (name, type(err).__name__))
    return run


bot_route = _guard(_bot_route, "bot_route")
owner_route = _guard(_owner_route, "owner_route")
