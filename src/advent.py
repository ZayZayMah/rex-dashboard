"""
Advent calendar (December). One door per person per day, shared by the website and the Discord message.

 * The Worker decides the prize and records the claim, so the website and Discord can never give two prizes for the same day.
   The claim lock is an atomic "create if missing" in the Hub Durable Object.
 * Prizes that change Premium / Ultra / branding / roles are queued as GRANTS. The bot applies them (it owns those settings) and confirms.
 * Owners control it from Owner tools: on/off, which day it is, when the next door opens. Doors open on a clock that is anchored to that setting.

Keys (all "hot", kept in the Hub):
  adv:cfg            {on, day, next_at, dm_sent, test}
  adv:c:<uid>:<day>  the claim (also the lock)
  adv:u:<uid>        {name, claims:{day:{p,st,gid}}, tags:[{id,label,exp}], stickers:{id:n}, lifetime}
  adv:gq             grants waiting for the bot
  adv:msgs           Discord messages the bot keeps up to date
  adv:stats          counters for the closing card
"""
import calendar
import json
import secrets
import time

import features
from schema import SNOWFLAKE, clean_str

H = features.H

LAST_DAY = 25
OFFICIAL = "1550512979655794760"
END_DAY = 26                 # day 26 = the Merry Christmas card
TTL = 120 * 86400
TIER_ORDER = ["common", "uncommon", "rare", "epic", "legendary", "mythic"]
W_DAY1 = {"common": 46.0, "uncommon": 31.0, "rare": 14.0, "epic": 6.5, "legendary": 2.5}
W_DAY25 = {"common": 14.0, "uncommon": 24.0, "rare": 30.0, "epic": 21.0, "legendary": 11.0}
LIFETIME_DAY1 = 10000        # 1 in 10,000 on day 1
LIFETIME_DAY25 = 5000        # 1 in 5,000 on Christmas day


def _p(pid, name, tier, kind, days, desc, label=None, once=False):
    return {"id": pid, "name": name, "tier": tier, "kind": kind, "days": days, "desc": desc, "label": label, "once": once}


PRIZES = [
    # common: little things
    _p("sticker_snow", "Snowflake sticker", "common", "sticker", None, "A collectible sticker for your profile collection."),
    _p("sticker_candy", "Candy cane sticker", "common", "sticker", None, "A collectible sticker for your profile collection."),
    _p("sticker_gift", "Gift sticker", "common", "sticker", None, "A collectible sticker for your profile collection."),
    _p("sticker_reindeer", "Reindeer sticker", "common", "sticker", None, "A collectible sticker for your profile collection."),
    _p("sticker_snowman", "Snowman sticker", "common", "sticker", None, "A collectible sticker for your profile collection."),
    _p("sticker_cocoa", "Hot cocoa sticker", "common", "sticker", None, "A collectible sticker for your profile collection."),
    _p("letter_santa", "A letter from Santa", "common", "letter", None, "Rex sends you a personal letter from Santa in your DMs."),
    _p("tag_snowflake", "Snowflake profile tag (3 days)", "common", "tag", 3, "A \u2744\ufe0f tag next to your name on your Rex profile for 3 days. Rex also gives you a matching role in the official server.", "\u2744\ufe0f Snowflake"),
    _p("acct_premium_1", "Account Premium (1 day)", "common", "acct_premium", 1, "Rex Premium on your whole account, and every server you own, for 1 day."),
    # uncommon
    _p("tag_elf", "Elf profile tag (7 days)", "uncommon", "tag", 7, "A \U0001f9dd tag on your Rex profile for 7 days, plus a matching role in the official server.", "\U0001f9dd Elf"),
    _p("tag_reindeer", "Reindeer profile tag (7 days)", "uncommon", "tag", 7, "A \U0001f98c tag on your Rex profile for 7 days, plus a matching role in the official server.", "\U0001f98c Reindeer"),
    _p("acct_premium_2", "Account Premium (2 days)", "uncommon", "acct_premium", 2, "Rex Premium on your whole account, and every server you own, for 2 days."),
    _p("branding_3", "Personalised Bot Branding (3 days)", "uncommon", "branding", 3, "Give Rex its own nickname, status and picture in one server of your choice for 3 days."),
    _p("srv_premium_1", "Server Premium (1 day)", "uncommon", "srv_premium", 1, "Rex Premium for one server of your choice for 1 day."),
    _p("role_7", "Festive role (7 days)", "uncommon", "role", 7, "Rex creates a festive role for you in the official server and gives it to you for 7 days."),
    # rare
    _p("tag_star", "Golden Star profile tag (14 days)", "rare", "tag", 14, "A \u2b50 tag on your Rex profile for 14 days, plus a matching role in the official server.", "\u2b50 Golden Star"),
    _p("tag_snowman", "Snowman King profile tag (14 days)", "rare", "tag", 14, "A \u26c4 tag on your Rex profile for 14 days, plus a matching role in the official server.", "\u26c4 Snowman King"),
    _p("acct_premium_7", "Account Premium (7 days)", "rare", "acct_premium", 7, "Rex Premium on your whole account, and every server you own, for a week."),
    _p("srv_premium_7", "Server Premium (7 days)", "rare", "srv_premium", 7, "Rex Premium for one server of your choice for a week."),
    _p("branding_14", "Personalised Bot Branding (14 days)", "rare", "branding", 14, "Give Rex its own nickname, status and picture in one server of your choice for 14 days."),
    _p("role_14", "Festive role (14 days)", "rare", "role", 14, "Rex creates a festive role for you in the official server and gives it to you for 14 days."),
    # epic
    _p("tag_santa", "Santa's Helper profile tag (30 days)", "epic", "tag", 30, "A \U0001f385 tag on your Rex profile for 30 days, plus a matching role in the official server.", "\U0001f385 Santa's Helper"),
    _p("acct_premium_14", "Account Premium (14 days)", "epic", "acct_premium", 14, "Rex Premium on your whole account, and every server you own, for 14 days."),
    _p("srv_premium_14", "Server Premium (14 days)", "epic", "srv_premium", 14, "Rex Premium for one server of your choice for 14 days."),
    _p("srv_ultra_3", "Server Ultra trial (3 days)", "epic", "srv_ultra", 3, "Rex Ultra for one server of your choice for 3 days."),
    _p("branding_30", "Personalised Bot Branding (30 days)", "epic", "branding", 30, "Give Rex its own nickname, status and picture in one server of your choice for 30 days."),
    _p("role_30", "Festive role (30 days)", "epic", "role", 30, "Rex creates a festive role for you in the official server and gives it to you for 30 days."),
    # legendary
    _p("srv_ultra_7", "Server Ultra trial (7 days)", "legendary", "srv_ultra", 7, "Rex Ultra for one server of your choice for a week."),
    _p("srv_ultra_14", "Server Ultra trial (14 days)", "legendary", "srv_ultra", 14, "Rex Ultra for one server of your choice for 14 days."),
    _p("acct_premium_30", "Account Premium (30 days)", "legendary", "acct_premium", 30, "Rex Premium on your whole account, and every server you own, for a month."),
    _p("tag_legend", "Rex Legend profile tag (forever)", "legendary", "tag", None, "A \U0001f451 tag on your Rex profile that never expires, plus a Rex Legend role in the official server.", "\U0001f451 Rex Legend", True),
    # mythic
    _p("lifetime_ultra", "Free Lifetime Ultra", "mythic", "lifetime_ultra", None, "Rex Ultra forever on every server you own, including servers you add later.", None, True),
]
BY_ID = {p["id"]: p for p in PRIZES}
NEEDS_SERVER = ("srv_premium", "srv_ultra", "branding")


def _now():
    return int(time.time())


def _day_of(t):
    return int(time.strftime("%d", time.gmtime(t)))


def start_epoch():
    return calendar.timegm((2026, 11, 30, 0, 0, 0))


def pub(p):
    if not p:
        return None
    return {"id": p["id"], "name": p["name"], "tier": p["tier"], "kind": p["kind"], "days": p["days"], "desc": p["desc"], "img": "/img/advent/%s.png" % p["id"],
            "needs": "server" if p["kind"] in NEEDS_SERVER else ""}


# ------------------------------------------------------------------ odds
def weights(day):
    t = (min(max(day, 1), LAST_DAY) - 1) / (LAST_DAY - 1)
    return {k: W_DAY1[k] + (W_DAY25[k] - W_DAY1[k]) * t for k in W_DAY1}


def lifetime_one_in(day):
    t = (min(max(day, 1), LAST_DAY) - 1) / (LAST_DAY - 1)
    p = 1 / LIFETIME_DAY1 + (1 / LIFETIME_DAY25 - 1 / LIFETIME_DAY1) * t
    return int(round(1 / p))


def roll(day, user=None):
    """Picks a prize. `user` is the person's record, so one-time prizes are not given twice."""
    user = user or {}
    if not user.get("lifetime") and secrets.randbelow(lifetime_one_in(day)) == 0:
        return BY_ID["lifetime_ultra"]
    pool = {}
    for p in PRIZES:
        if p["tier"] == "mythic":
            continue
        if p["once"] and p["id"] in (user.get("won") or []):
            continue
        pool.setdefault(p["tier"], []).append(p)
    wts = {k: v for k, v in weights(day).items() if k in pool}
    total = sum(wts.values())
    x = secrets.randbelow(10 ** 6) / 10 ** 6 * total
    for tier in TIER_ORDER:
        if tier in wts:
            x -= wts[tier]
            if x <= 0:
                return secrets.choice(pool[tier])
    return secrets.choice(pool["common"])


def odds_view(day):
    w = weights(day)
    total = sum(w.values())
    tiers = []
    for tier in TIER_ORDER[:-1]:
        tiers.append({"tier": tier, "pct": round(w[tier] / total * 100, 1), "prizes": [pub(p) for p in PRIZES if p["tier"] == tier]})
    one = lifetime_one_in(day)
    tiers.append({"tier": "mythic", "pct": None, "one_in": one, "prizes": [pub(BY_ID["lifetime_ultra"])]})
    return {"day": day, "tiers": tiers, "lifetime_one_in": one}


# ------------------------------------------------------------------ clock
async def _cfg(w):
    return await w.store.get("adv:cfg") or {}


def clock(cfg, t=None):
    t = t or _now()
    if not cfg or not cfg.get("on"):
        return {"on": False, "day": 0, "next_at": None}
    d, n = int(cfg.get("day") or 1), int(cfg.get("next_at") or t + 86400)
    if t >= n:
        k = (t - n) // 86400 + 1
        d += k
        n += k * 86400
    d = min(d, END_DAY)
    return {"on": True, "day": d, "next_at": n if d <= LAST_DAY else None}


async def state(w):
    cfg = await _cfg(w)
    st = clock(cfg)
    dm = (not cfg.get("on")) and (not cfg.get("dm_sent")) and start_epoch() <= _now() < calendar.timegm((2026, 12, 26, 0, 0, 0))
    st["dm"] = bool(dm)
    st["t"] = _now()
    return st


# ------------------------------------------------------------------ people
async def _user(w, uid):
    return await w.store.get("adv:u:" + uid) or {"claims": {}, "tags": [], "stickers": {}, "lifetime": False, "won": []}


def _active_tags(rec):
    t = _now()
    return [x for x in rec.get("tags") or [] if not x.get("exp") or x["exp"] > t]


async def profile_view(w, uid):
    rec = await _user(w, uid)
    tags = _active_tags(rec)
    return {"tags": [{"label": x["label"], "exp": x.get("exp")} for x in tags], "stickers": rec.get("stickers") or {}, "lifetime": bool(rec.get("lifetime")),
            "claimed": len(rec.get("claims") or {})}


def _claim_view(day, claim):
    if not claim:
        return None
    return {"day": day, "prize": pub(BY_ID.get(claim.get("p"))), "state": claim.get("st"), "gid": claim.get("gid"), "t": claim.get("t")}


async def _queue_grant(w, g):
    q = await w.store.get("adv:gq") or []
    q.append(g)
    await w.store.put("adv:gq", q[-300:], 30 * 86400)


async def _bump_stats(w, prize, day, new_user):
    s = await w.store.get("adv:stats") or {"claims": {}, "prizes": {}, "users": 0}
    s["claims"][str(day)] = s["claims"].get(str(day), 0) + 1
    s["prizes"][prize["id"]] = s["prizes"].get(prize["id"], 0) + 1
    if new_user:
        s["users"] = s.get("users", 0) + 1
    await w.store.put("adv:stats", s, TTL)


# ------------------------------------------------------------------ claiming
async def claim(w, uid, name, src, test=False):
    """Opens today's door for this person. Returns {ok, already, claim, state}."""
    st = await state(w)
    if not st["on"]:
        return {"ok": False, "error": "The advent calendar isn't open right now."}
    day = st["day"]
    if day > LAST_DAY:
        return {"ok": False, "error": "The calendar has finished. Merry Christmas!"}
    rec = await _user(w, uid)
    prize = roll(day, rec)
    key = "adv:c:%s:%d" % (uid, day)
    claim_rec = {"p": prize["id"], "t": _now(), "src": src, "st": "pending" if prize["kind"] in NEEDS_SERVER else "done", "gid": None}
    try:
        won = await w.store.put_nx(key, claim_rec, TTL)
    except Exception as err:
        print("advent put_nx failed:", type(err).__name__, str(err)[:200])
        return {"ok": False, "error": "The Hub could not save your claim (%s). Deploy the newest website zip, then try again." % type(err).__name__}
    if not won:
        old = await w.store.get(key) or {}
        if not old:
            return {"ok": False, "error": "The Hub did not accept the claim. Deploy the newest website zip (it adds the claim lock), then try again."}
        return {"ok": True, "already": True, "claim": _claim_view(day, old), "state": st}
    new_user = not rec.get("claims")
    rec["name"] = clean_str(name, 60)
    rec["claims"][str(day)] = {"p": prize["id"], "st": claim_rec["st"], "gid": None}
    rec.setdefault("won", [])
    if prize["once"]:
        rec["won"].append(prize["id"])
    gid_id = "%s-%d-%d" % (uid, day, _now())      # unique per claim, so clearing a claim and opening the door again gets a fresh DM and prize (the bot remembers finished grant ids)
    if prize["kind"] == "tag":
        _add_tag(rec, prize["id"], prize["label"], prize["days"])
        await _queue_grant(w, {"id": gid_id + "-role", "uid": uid, "kind": "role", "gid": OFFICIAL, "days": prize["days"], "label": prize["label"], "day": day, "prize": prize["id"], "t": _now()})
    elif prize["kind"] == "role":
        await _queue_grant(w, {"id": gid_id + "-role", "uid": uid, "kind": "role", "gid": OFFICIAL, "days": prize["days"], "label": "", "day": day, "prize": prize["id"], "t": _now()})
    elif prize["kind"] == "sticker":
        rec["stickers"][prize["id"]] = rec["stickers"].get(prize["id"], 0) + 1
    elif prize["kind"] == "acct_premium":
        await _queue_grant(w, {"id": gid_id, "uid": uid, "kind": "acct_premium", "days": prize["days"], "day": day, "prize": prize["id"], "t": _now()})
    elif prize["kind"] == "lifetime_ultra":
        rec["lifetime"] = True
        await _queue_grant(w, {"id": gid_id, "uid": uid, "kind": "lifetime_ultra", "day": day, "prize": prize["id"], "t": _now()})
    await w.store.put("adv:u:" + uid, rec, TTL)
    await _bump_stats(w, prize, day, new_user)
    if src == "web":      # the bot DMs the prize (with a server dropdown when one is needed). A Discord claim is DM'd by the bot itself.
        await _queue_grant(w, {"id": gid_id + "-n", "uid": uid, "kind": "notify", "day": day, "prize": prize["id"], "p": pub(prize), "needs": prize["kind"] in NEEDS_SERVER, "name": rec.get("name") or "", "t": _now()})
    return {"ok": True, "already": False, "claim": _claim_view(day, claim_rec), "state": st}


def _add_tag(rec, pid, label, days):
    exp = _now() + days * 86400 if days else None
    for x in rec["tags"]:
        if x["id"] == pid:           # the same tag again adds time
            if x.get("exp") and exp:
                x["exp"] = max(x["exp"], _now()) + days * 86400
            else:
                x["exp"] = exp
            return
    rec["tags"].append({"id": pid, "label": label, "exp": exp})
    rec["tags"] = rec["tags"][-12:]


async def my_state(w, uid):
    st = await state(w)
    rec = await _user(w, uid)
    claims = {}
    for d, c in (rec.get("claims") or {}).items():
        claims[d] = _claim_view(int(d), c)
    today = claims.get(str(st["day"])) if st["on"] and st["day"] <= LAST_DAY else None
    out = {"state": st, "claims": claims, "today": today, "odds": odds_view(min(max(st["day"], 1), LAST_DAY)), "profile": await profile_view(w, uid)}
    if st["on"] and st["day"] > LAST_DAY:
        out["finale"] = await finale(w)
    return out


async def apply(w, uid, day, gid, from_bot=False):
    key = "adv:c:%s:%d" % (uid, day)
    claim_rec = await w.store.get(key)
    if not claim_rec or claim_rec.get("st") != "pending":
        return {"ok": False, "error": "There is nothing waiting to be applied for that day."}
    prize = BY_ID[claim_rec["p"]]
    if not SNOWFLAKE.match(str(gid)):
        return {"ok": False, "error": "Pick a server first."}
    if not await w.store.put_nx("adv:x:%s:%d" % (uid, day), {"c": "apply"}, TTL):
        return {"ok": False, "error": "You already chose what to do with this prize."}
    claim_rec["st"], claim_rec["gid"] = "queued", str(gid)
    await w.store.put(key, claim_rec, TTL)
    rec = await _user(w, uid)
    if str(day) in rec["claims"]:
        rec["claims"][str(day)].update(st="queued", gid=str(gid))
        await w.store.put("adv:u:" + uid, rec, TTL)
    await _queue_grant(w, {"id": "%s-%d" % (uid, day), "uid": uid, "kind": prize["kind"], "days": prize["days"], "gid": str(gid), "day": day, "prize": prize["id"], "t": _now()})
    return {"ok": True, "claim": _claim_view(day, claim_rec)}


async def exchange(w, uid, day):
    """No server fits? Swap a server prize for a 30-day profile tag."""
    key = "adv:c:%s:%d" % (uid, day)
    claim_rec = await w.store.get(key)
    if not claim_rec or claim_rec.get("st") != "pending":
        return {"ok": False, "error": "There is nothing to swap for that day."}
    if not await w.store.put_nx("adv:x:%s:%d" % (uid, day), {"c": "swap"}, TTL):
        return {"ok": False, "error": "You already chose what to do with this prize."}
    rec = await _user(w, uid)
    _add_tag(rec, "tag_gift", "\U0001f381 Gift Giver", 30)
    claim_rec["st"] = "exchanged"
    if str(day) in rec["claims"]:
        rec["claims"][str(day)]["st"] = "exchanged"
    await w.store.put(key, claim_rec, TTL)
    await w.store.put("adv:u:" + uid, rec, TTL)
    return {"ok": True, "message": "Swapped for a \U0001f381 Gift Giver profile tag (30 days)."}


async def undo(w, uid, day):
    """Owner testing helper: forget a claim so the same account can open the door again."""
    await w.store.delete("adv:c:%s:%d" % (uid, day))
    await w.store.delete("adv:x:%s:%d" % (uid, day))
    rec = await _user(w, uid)
    rec["claims"].pop(str(day), None)
    await w.store.put("adv:u:" + uid, rec, TTL)


# ------------------------------------------------------------------ the closing card
async def finale(w):
    s = await w.store.get("adv:stats") or {"claims": {}, "prizes": {}, "users": 0}
    best = sorted(((BY_ID[k], n) for k, n in s["prizes"].items() if k in BY_ID), key=lambda x: (-TIER_ORDER.index(x[0]["tier"]), -x[1]))
    return {"total": sum(s["claims"].values()), "people": s.get("users", 0), "best": [{"name": p["name"], "tier": p["tier"], "n": n, "img": "/img/advent/%s.png" % p["id"]} for p, n in best[:8]],
            "lifetime": s["prizes"].get("lifetime_ultra", 0)}


# ------------------------------------------------------------------ website routes (signed in)
def _guild_choices(session, need, index):
    """Servers the person can put a server prize on: admin for Premium/Ultra/branding, any membership for a role. Rex has to be in it."""
    out = []
    for g in session.get("guilds") or []:
        known = index.get(g["id"])
        if known is None:
            continue
        admin = bool(g.get("admin") or g.get("owner"))
        if not admin:
            continue
        out.append({"id": g["id"], "name": g["name"]})
    if need == "role" and OFFICIAL not in {x["id"] for x in out}:
        out.append({"id": OFFICIAL, "name": "Rex Official Server"})      # anyone in the official server can win a role there
    return out[:50]


async def _user_route(w, request, url, path, method, session):
    HttpError, json_response, rate_limited = H("HttpError"), H("json_response"), H("rate_limited")
    uid = session["user"]["id"]
    if path == "/api/advent/state" and method == "GET":
        return json_response(await my_state(w, uid))
    if path == "/api/advent/claim" and method == "POST":
        w.check_mutation(request, url, session)
        if rate_limited("advclaim:" + uid, 6, 60):
            raise HttpError(429, "slow_down", "Slow down a little.")
        out = await claim(w, uid, session["user"].get("name") or session["user"].get("username"), "web")
        if not out.get("ok"):
            raise HttpError(400, "closed", out.get("error") or "Not available.")
        return json_response(out)
    if path == "/api/advent/servers" and method == "GET":
        from urllib.parse import parse_qs
        day = int((parse_qs(url.query).get("day") or ["0"])[0] or 0)
        claim_rec = await w.store.get("adv:c:%s:%d" % (uid, day))
        if not claim_rec or claim_rec.get("st") != "pending":
            return json_response({"servers": []})
        need = "role" if BY_ID[claim_rec["p"]]["kind"] == "role" else "admin"
        return json_response({"servers": _guild_choices(session, need, await w.store.get("bot:guilds") or {})})
    if path == "/api/advent/apply" and method == "POST":
        w.check_mutation(request, url, session)
        body = await w.read_json(request, 512)
        day, gid = int(body.get("day") or 0), str(body.get("gid") or "")
        claim_rec = await w.store.get("adv:c:%s:%d" % (uid, day))
        if not claim_rec:
            raise HttpError(400, "bad_request", "No prize for that day.")
        need = "role" if BY_ID[claim_rec["p"]]["kind"] == "role" else "admin"
        if gid not in {g["id"] for g in _guild_choices(session, need, await w.store.get("bot:guilds") or {})}:
            raise HttpError(400, "bad_server", "Pick one of the servers in the list.")
        out = await apply(w, uid, day, gid)
        if not out.get("ok"):
            raise HttpError(400, "bad_request", out["error"])
        return json_response(out)
    if path == "/api/advent/exchange" and method == "POST":
        w.check_mutation(request, url, session)
        body = await w.read_json(request, 256)
        out = await exchange(w, uid, int(body.get("day") or 0))
        if not out.get("ok"):
            raise HttpError(400, "bad_request", out["error"])
        return json_response(out)
    raise HttpError(404, "not_found", "Not found.")


# ------------------------------------------------------------------ owner routes
async def _owner_route(w, request, url, path, method, session):
    HttpError, json_response = H("HttpError"), H("json_response")
    uid = session["user"]["id"]
    if method == "GET":
        cfg = await _cfg(w)
        s = await w.store.get("adv:stats") or {"claims": {}, "prizes": {}, "users": 0}
        return json_response({"cfg": {"on": bool(cfg.get("on")), "day": cfg.get("day"), "next_at": cfg.get("next_at"), "dm_sent": bool(cfg.get("dm_sent"))}, "state": await state(w), "stats": s, "finale": await finale(w),
                              "msgs": len(await w.store.get("adv:msgs") or []), "hub_error": w.store.hub_error or ""})
    w.check_mutation(request, url, session)
    body = await w.read_json(request, 1024)
    op = body.get("op")
    cfg = await _cfg(w)
    t = _now()
    if op == "start":                        # match today's date: Dec 2 = door 2, the next one opens at midnight UTC
        lt = time.gmtime(t)
        d = lt.tm_mday if lt.tm_mon == 12 else 1
        cfg.update(on=True, day=min(max(d, 1), LAST_DAY), next_at=(t // 86400 + 1) * 86400)
    elif op == "set":
        d = int(body.get("day") or 1)
        if not 1 <= d <= END_DAY:
            raise HttpError(400, "bad_request", "Day must be 1 to 26.")
        if body.get("in_hours") is not None:
            nxt = t + int(float(body["in_hours"]) * 3600)
        elif body.get("next_at"):
            nxt = int(body["next_at"])
        else:
            nxt = cfg.get("next_at") or t + 86400
        if nxt < t - 60 or nxt > t + 3 * 86400:
            raise HttpError(400, "bad_request", "The next door must open within the next 3 days.")
        cfg.update(day=d, next_at=nxt, on=bool(cfg.get("on", False)) if "on" not in body else bool(body["on"]))
    elif op == "off":
        cfg["on"] = False
    elif op == "on":
        if not cfg.get("day"):
            raise HttpError(400, "bad_request", "Set the day first, or press Start.")
        cfg["on"] = True
    elif op == "end":
        cfg.update(on=True, day=END_DAY, next_at=t + 86400)
    elif op == "undo_me":
        d = int(body.get("day") or clock(cfg)["day"] or 1)
        await undo(w, uid, d)
        return json_response({"ok": True})
    elif op == "preview":
        d = min(max(int(body.get("day") or 1), 1), LAST_DAY)
        return json_response({"rolls": [pub(roll(d)) for _ in range(20)], "odds": odds_view(d)})
    else:
        raise HttpError(400, "bad_request", "Unknown action.")
    await w.store.put("adv:cfg", cfg)
    return json_response({"ok": True, "state": await state(w)})


# ------------------------------------------------------------------ bot routes
async def _bot_route(w, request, tail, method):
    HttpError, json_response = H("HttpError"), H("json_response")
    if tail == ["state"] and method == "GET":
        st = await state(w)
        st["msgs"] = await w.store.get("adv:msgs") or []
        st["finale"] = await finale(w) if st["on"] and st["day"] > LAST_DAY else None
        return json_response(st)
    if tail == ["claim"] and method == "POST":
        body = await w.read_json(request, 1024)
        uid = str(body.get("uid") or "")
        if not SNOWFLAKE.match(uid):
            raise HttpError(400, "bad_request", "Bad user id.")
        return json_response(await claim(w, uid, str(body.get("name") or ""), "discord"))
    if tail == ["mine"] and method == "POST":
        body = await w.read_json(request, 256)
        uid = str(body.get("uid") or "")
        if not SNOWFLAKE.match(uid):
            raise HttpError(400, "bad_request", "Bad user id.")
        st = await state(w)
        c = await w.store.get("adv:c:%s:%d" % (uid, st["day"])) if st["on"] else None
        return json_response({"state": st, "claim": _claim_view(st["day"], c)})
    if tail == ["odds"] and method == "GET":
        st = await state(w)
        return json_response(odds_view(min(max(st["day"], 1), LAST_DAY)))
    if tail == ["apply"] and method == "POST":
        body = await w.read_json(request, 512)
        return json_response(await apply(w, str(body.get("uid") or ""), int(body.get("day") or 0), str(body.get("gid") or ""), True))
    if tail == ["exchange"] and method == "POST":
        body = await w.read_json(request, 256)
        return json_response(await exchange(w, str(body.get("uid") or ""), int(body.get("day") or 0)))
    if tail == ["msgs"] and method == "POST":
        body = await w.read_json(request, 4096)
        msgs = await w.store.get("adv:msgs") or []
        if body.get("remove"):
            msgs = [m for m in msgs if str(m["mid"]) != str(body["remove"])]
        else:
            gid, cid, mid = str(body.get("gid") or ""), str(body.get("cid") or ""), str(body.get("mid") or "")
            if not (SNOWFLAKE.match(gid) and SNOWFLAKE.match(cid) and SNOWFLAKE.match(mid)):
                raise HttpError(400, "bad_request", "Bad ids.")
            for m in msgs:
                if m["mid"] == mid:
                    m["day"] = int(body.get("day") or 0)
                    break
            else:
                msgs.append({"gid": gid, "cid": cid, "mid": mid, "day": int(body.get("day") or 0)})
        await w.store.put("adv:msgs", msgs[-40:], TTL)
        return json_response({"ok": True})
    if tail == ["ack"] and method == "POST":
        body = await w.read_json(request, 16 * 1024)
        ids = {str(i) for i in body.get("ids") or []}
        if ids:
            q = [g for g in (await w.store.get("adv:gq") or []) if g["id"] not in ids]
            await w.store.put("adv:gq", q, 30 * 86400)
            for gid_, res in (body.get("results") or {}).items():
                parts = str(gid_).split("-")
                if not (len(parts) == 2 or (len(parts) == 3 and parts[2].isdigit())):      # "uid-day" (old) or "uid-day-claimtime"
                    continue
                uid_, day_ = parts[0], parts[1]
                key = "adv:c:%s:%s" % (uid_, day_)
                c = await w.store.get(key)
                if c and isinstance(res, dict):
                    c["st"] = "applied" if res.get("ok") else "failed"
                    c["note"] = clean_str(res.get("note"), 160)
                    await w.store.put(key, c, TTL)
                    rec = await _user(w, uid_)
                    if day_ in rec["claims"]:
                        rec["claims"][day_]["st"] = c["st"]
                        await w.store.put("adv:u:" + uid_, rec, TTL)
        if body.get("dm_sent"):
            cfg = await _cfg(w)
            cfg["dm_sent"] = True
            await w.store.put("adv:cfg", cfg)
        return json_response({"ok": True})
    raise HttpError(404, "not_found", "Not found.")


async def take_grants(w):
    """Grants for the bot poll. They stay in the queue until the bot confirms; one that was sent less than 40s ago is not sent again."""
    q = await w.store.get("adv:gq") or []
    t = _now()
    out = []
    for g in q:
        if t - int(g.get("sent", 0)) >= 40 and len(out) < 20:
            g["sent"] = t
            out.append({k: v for k, v in g.items() if k != "sent"})
    if out:
        await w.store.put("adv:gq", q, 30 * 86400)
    return out


def _guarded(fn, name):
    async def run(*a, **k):
        HttpError = H("HttpError")
        try:
            return await fn(*a, **k)
        except HttpError:
            raise
        except (ValueError, TypeError, KeyError, AttributeError) as err:
            if name != "bot_route":
                raise HttpError(400, "bad_request", "That request was not valid.")
            print("advent %s bad input:" % name, type(err).__name__, str(err)[:200])
            raise HttpError(400, "bad_request", "That request was not valid.")
        except Exception as err:
            print("advent %s crashed:" % name, type(err).__name__, str(err)[:300])
            raise HttpError(500, "advent_error", "Advent error in %s: %s: %s" % (name, type(err).__name__, str(err)[:160]))
    return run


user_route = _guarded(_user_route, "user_route")
owner_route = _guarded(_owner_route, "owner_route")
bot_route = _guarded(_bot_route, "bot_route")
