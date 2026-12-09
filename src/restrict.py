"""Website protection: attacks, restrictions and website bans.

What this catches: ONE person or connection hammering the site (floods of requests, or keep running into rate limits). Network-level DDoS (L3/L4) is
absorbed by Cloudflare before it reaches this code. Counters live in the Worker's memory, so a flood spread over many machines is Cloudflare's job, not this.

Limits are set so normal use never gets near them: a page loads a handful of requests, and a person clicking around fast stays far below the flood line.

A restriction stops the account (or the connection, if nobody was logged in) from using ANY Rex page or API. They only get /restricted, which shows
why, the punishment ID and a log-out button, and sends them back home by itself when nothing is active any more.

Keys (hot, kept in the Hub):
  rst:u:<uid>   active restriction/ban on an account: {pid, kind, scope, reason, by, at, until, review, appeal, status}
  rst:ip:<hash> active restriction on a connection (a hash, never the raw address)
  rst:n:<id>    how many times this account/connection was restricted (decides how long the next one lasts)
"""
import hashlib
import re
import time

import features
import punish
from schema import clean_str

H = features.H
FLOOD_LIMIT, FLOOD_WINDOW = 220, 10          # requests per connection / account in 10 s (a normal page load is ~10)
STRIKE_LIMIT, STRIKE_WINDOW = 35, 120        # times running into a rate limit in 2 minutes
DURATIONS = [3600, 6 * 3600, 24 * 3600, 7 * 86400]
IP_DURATIONS = [1800, 2 * 3600, 12 * 3600, 24 * 3600]
ALLOWED = {("GET", "/api/restricted"), ("POST", "/api/logout")}
_REQ = {}
_STRIKE = {}


def _salt(w):
    return str(getattr(w.env, "RESTRICT_SALT", "") or getattr(w.env, "SESSION_SECRET", "") or "rex-restrict")


def ip_hash(w, request):
    ip = request.headers.get("CF-Connecting-IP") or "?"
    return hashlib.sha256((_salt(w) + "|" + ip).encode()).hexdigest()[:20]


def is_active(rec):
    if not rec or rec.get("status") == "lifted":
        return False
    until = int(rec.get("until") or 0)
    return not until or until > time.time()


async def _get(w, key):
    rec = await w.store.get(key)
    if rec and not is_active(rec):
        await w.store.delete(key)                       # ran out: the account is free again
        if rec.get("pid"):
            await punish.mark(w, rec["pid"], "expired", "ran out")
        return None
    return rec


async def current(w, uid, ih):
    """The restriction that applies right now (account first), or None."""
    if uid:
        rec = await _get(w, "rst:u:" + uid)
        if rec:
            return rec
    return await _get(w, "rst:ip:" + ih) if ih else None


def _trim(bucket, key, window, now):
    hits = [x for x in bucket.get(key, []) if now - x < window]
    hits.append(now)
    bucket[key] = hits
    if len(bucket) > 3000:
        bucket.clear()
    return len(hits)


async def _apply(w, uid, name, ih, reason, kind="site_restrict", by="Rex security", seconds=0, appeal=False, review="review"):
    """Creates the punishment + the active record. uid '' = connection only."""
    ident = uid or ih
    n = int(await w.store.get("rst:n:" + ident) or 0)
    if not seconds and kind == "site_restrict":
        table = DURATIONS if uid else IP_DURATIONS
        seconds = table[min(n, len(table) - 1)]
    scope = "account" if uid else "connection"
    pid = await punish.create_site(w, uid or ("ip:" + ih[:8]), name or ("Connection " + ih[:6]), kind, reason, by=by, seconds=seconds,
                                   action="ban" if kind == "site_ban" else "restriction")
    p = await punish.get(w, pid)
    p.update({"scope": scope, "appeal": bool(appeal), "review": review, "ih": ih})
    await punish.save(w, p)
    rec = {"pid": pid, "kind": kind, "scope": scope, "reason": clean_str(reason, 300), "by": clean_str(by, 40), "at": int(time.time()),
           "until": int(time.time()) + seconds if seconds else 0, "review": review, "appeal": bool(appeal), "status": "active"}
    await w.store.put("rst:u:" + uid if uid else "rst:ip:" + ih, rec)
    await w.store.put("rst:n:" + ident, n + 1, ttl=30 * 86400)
    return pid, rec


async def trigger(w, session, ih, why):
    """Automatic restriction after an attack. The person's account (if logged in) and their connection are both stopped."""
    uid = str(session["user"]["id"]) if session else ""
    name = (session or {}).get("user", {}).get("name") if session else ""
    pid = None
    if uid:
        pid, _ = await _apply(w, uid, name, ih, "Automatic: " + why)
    if not await w.store.get("rst:ip:" + ih):
        pid2, _ = await _apply(w, "", "", ih, "Automatic: " + why)
        pid = pid or pid2
    print("restricted", uid or "ip:" + ih[:6], why)
    return pid


async def note_request(w, request, session):
    """Counts the request. Returns a reason when it crosses the flood line."""
    if session and w.is_owner(session):
        return ""
    now = time.time()
    ih = ip_hash(w, request)
    if _trim(_REQ, "i:" + ih, FLOOD_WINDOW, now) > FLOOD_LIMIT:
        return "too many requests in a few seconds (possible attack)"
    if session and _trim(_REQ, "u:" + str(session["user"]["id"]), FLOOD_WINDOW, now) > FLOOD_LIMIT:
        return "too many requests in a few seconds (possible attack)"
    return ""


async def note_rejection(w, request):
    """Called whenever a request was refused for going over a rate limit. Keeps going after many rejections = an attack."""
    try:
        session = await w.get_session(request)
        if session and w.is_owner(session):
            return
        ih = ip_hash(w, request)
        if await current(w, str(session["user"]["id"]) if session else "", ih):
            return                                       # already restricted
        ident = ("u:" + str(session["user"]["id"])) if session else "i:" + ih
        if _trim(_STRIKE, ident, STRIKE_WINDOW, time.time()) >= STRIKE_LIMIT:
            _STRIKE.pop(ident, None)
            await trigger(w, session, ih, "kept hitting rate limits (possible attack)")
    except Exception as err:
        print("note_rejection failed:", type(err).__name__, str(err)[:120])


def blocked(rec):
    return H("json_response")({"error": "restricted", "message": "This account or connection is restricted.", "restricted": True}, 403, headers={"Retry-After": "60"})


async def gate(w, request, path, method):
    """Runs before everything. Returns a Response to stop the request, or None to carry on."""
    if path.startswith("/api/bot/"):
        return None                                      # the bot proves itself with its key
    session = await w.get_session(request)
    uid = str(session["user"]["id"]) if session else ""
    ih = ip_hash(w, request)
    rec = await current(w, uid, ih)
    if rec:
        if (method, path) in ALLOWED:
            if H("rate_limited")("rs:" + (uid or ih), 40, 60):
                raise H("HttpError")(429, "slow_down", "Too many requests.")
            return None
        if H("rate_limited")("rsx:" + (uid or ih), 30, 60):
            raise H("HttpError")(429, "slow_down", "Too many requests.")
        return blocked(rec) if path.startswith("/api/") else "redirect"
    why = await note_request(w, request, session)
    if why:
        await trigger(w, session, ih, why)
        return blocked(None) if path.startswith("/api/") else "redirect"
    return None


# ---------------------------------------------------------------- what the /restricted page shows
STATUS = {"review": "Under review", "final": "Decision finalised"}


async def info(w, request, session):
    uid = str(session["user"]["id"]) if session else ""
    rec = await current(w, uid, ip_hash(w, request))
    if not rec:
        return {"restricted": False}
    return {"restricted": True, "id": rec.get("pid"), "reason": rec.get("reason"), "scope": rec.get("scope"), "kind": rec.get("kind"),
            "status": STATUS.get(rec.get("review"), "Under review"), "appeal": bool(rec.get("appeal")), "until": int(rec.get("until") or 0),
            "auto": rec.get("by") == "Rex security", "csrf": (session or {}).get("csrf", "") if session else ""}


# ---------------------------------------------------------------- owners: website bans and review
def _row(p, rec):
    return {"id": p["id"], "uid": p.get("uid"), "name": p.get("name"), "kind": p.get("kind"), "scope": p.get("scope") or "account", "reason": p.get("reason"), "by": p.get("by"),
            "at": p.get("at"), "until": p.get("until") or 0, "status": p.get("status"), "appeal": bool(p.get("appeal")), "review": p.get("review") or "review", "live": bool(rec)}


async def _record_for(w, p):
    key = ("rst:u:" + p["uid"]) if p.get("scope") != "connection" else ("rst:ip:" + str(p.get("ih") or ""))
    rec = await w.store.get(key)
    return key, (rec if rec and rec.get("pid") == p["id"] and is_active(rec) else None)


async def owner_route(w, request, url, path, method, session):
    err, jr = H("HttpError"), H("json_response")
    if method == "GET":
        rows = []
        for pid in (await w.store.get("pun:idx") or [])[:600]:
            p = await punish.get(w, pid)
            if p and p.get("kind") in ("site_restrict", "site_ban"):
                _, rec = await _record_for(w, p)
                rows.append(_row(p, rec))
            if len(rows) >= 60:
                break
        return jr({"items": rows})
    w.check_mutation(request, url, session)
    body = await w.read_json(request, 2048)
    body = body if isinstance(body, dict) else {}
    op = str(body.get("op") or "")
    if H("rate_limited")("rsown:" + session["user"]["id"], 30, 60):
        raise err(429, "slow_down", "Slow down.")
    by = session["user"]["name"]
    if op == "ban":
        uid = clean_str(body.get("uid"), 30)
        if not re.match(r"^\d{5,25}$", uid):
            raise err(400, "bad_request", "That doesn't look like a Discord user ID.")
        if uid in w.owner_ids():
            raise err(400, "bad_request", "You can't ban an owner.")
        reason = clean_str(body.get("reason"), 300)
        if not reason:
            raise err(400, "bad_request", "Write a reason. The person will see it.")
        days = max(0, min(3650, H("clean_int")(body.get("days"), 0)))
        pid, _ = await _apply(w, uid, clean_str(body.get("name"), 60) or uid, "", reason, kind="site_ban", by=by, seconds=days * 86400, appeal=bool(body.get("appeal")), review="final")
        return jr({"ok": True, "id": pid})
    p = await punish.get(w, clean_str(body.get("id"), 10))
    if not p or p.get("kind") not in ("site_restrict", "site_ban"):
        raise err(404, "not_found", "That website punishment doesn't exist.")
    key, rec = await _record_for(w, p)
    if op == "lift":
        if rec:
            await w.store.delete(key)
        await punish.mark(w, p["id"], "lifted", "Lifted by " + by)
        return jr({"ok": True})
    if not rec:
        raise err(400, "not_active", "That one isn't active any more.")
    if op == "final":
        rec["review"], p["review"] = "final", "final"
    elif op == "extend":
        days = max(1, min(3650, H("clean_int")(body.get("days"), 1)))
        rec["until"] = int(time.time()) + days * 86400
        p["until"] = rec["until"]
        rec["review"], p["review"] = "final", "final"
    elif op == "appeal":
        rec["appeal"], p["appeal"] = bool(body.get("on")), bool(body.get("on"))
    else:
        raise err(400, "bad_request", "Unknown action.")
    await w.store.put(key, rec)
    await punish.save(w, p)
    return jr({"ok": True})
