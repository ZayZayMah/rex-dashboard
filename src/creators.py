"""Creator alerts (website side).

The website checks a username while someone types it, so the card can show green / red, the creator's picture and name, and their last upload.
Only public pages are read. Nothing here needs the creator to link an account.

  GET  /api/guilds/<gid>/creator-check?platform=tiktok&handle=donuttguys   -> {state, name, avatar, title, thumb, live, url}
  POST /api/guilds/<gid>/alert-test   {id, kind}                           -> queues a test alert for the bot to post (needs saved settings)

state is "valid" (found), "invalid" (the platform says it doesn't exist), "badformat" (can't be a name on that platform) or
"unknown" (the platform didn't answer or blocks lookups; nothing is claimed either way).

Limits: 60 checks a minute per person, 300 an hour per server, 600 a minute for everything, a pause after a platform says slow down,
and every answer is cached for 10 minutes.
"""
import json
import re
import time

import features
from schema import clean_str

H = features.H

PLATFORMS = {
    "youtube": {"label": "YouTube", "prefix": "www.youtube.com/@", "color": "#FF0033", "events": ["live", "video"], "re": r"^[A-Za-z0-9_.\-]{3,60}$"},
    "twitch": {"label": "Twitch", "prefix": "www.twitch.tv/", "color": "#9146FF", "events": ["live"], "re": r"^[A-Za-z0-9_]{3,25}$"},
    "tiktok": {"label": "TikTok", "prefix": "www.tiktok.com/@", "color": "#25F4EE", "events": ["live", "video"], "re": r"^[A-Za-z0-9_.]{2,24}$"},
    "kick": {"label": "Kick", "prefix": "kick.com/", "color": "#53FC18", "events": ["live"], "re": r"^[A-Za-z0-9_\-]{3,25}$"},
}
PAGE_URL = {"youtube": "https://www.youtube.com/@{h}", "twitch": "https://www.twitch.tv/{h}", "tiktok": "https://www.tiktok.com/@{h}", "kick": "https://kick.com/{h}"}
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
TTL = 600
_CACHE, _PAUSE, _TW = {}, {}, {"token": "", "exp": 0.0}
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def clean_handle(platform, text):
    """'https://www.tiktok.com/@donuttguys?lang=en', '@donuttguys' or 'donuttguys' -> 'donuttguys'. '' when it can't be one."""
    p = PLATFORMS.get(platform)
    t = str(text or "").strip()
    if not p or not t:
        return ""
    m = re.search(r"(?:youtube\.com/(?:@|c/|user/)|twitch\.tv/|tiktok\.com/@|kick\.com/)([^/?#\s]+)", t, re.I)
    if m:
        t = m.group(1)
    t = t.lstrip("@")
    return t if re.match(p["re"], t) else ""


def _meta(html, prop):
    m = re.search(r'<meta[^>]+property="' + prop + r'"[^>]+content="([^"]*)"', html) or re.search(r'<meta[^>]+content="([^"]*)"[^>]+property="' + prop + '"', html)
    return _unesc(m.group(1)) if m else ""


def _unesc(s):
    return str(s).replace("&amp;", "&").replace("&quot;", '"').replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">")


def _https(u):
    u = str(u or "")
    return u[:400] if u.startswith("https://") and '"' not in u and " " not in u else ""


async def _get(host, url, headers=None):
    """One polite request: paused for 5 minutes after the platform says slow down. Returns (status, text) or (0, '')."""
    if time.time() < _PAUSE.get(host, 0) or H("rate_limited")("crx:all", 600, 60):
        return 0, ""
    try:
        st, text = await H("http")("GET", url, {"User-Agent": UA, "Accept-Language": "en", **(headers or {})})
        if st in (429, 503):
            _PAUSE[host] = time.time() + 300
        return st, text
    except Exception:
        return 0, ""


async def _youtube(w, h):
    st, html = await _get("youtube", PAGE_URL["youtube"].format(h=h))
    if st == 404:
        return {"state": "invalid"}
    if st != 200:
        return {"state": "unknown"}
    cid = re.search(r'"(?:channelId|externalId)":"(UC[\w-]{22})"', html) or re.search(r'channel/(UC[\w-]{22})', html)
    name = re.sub(r"\s*-\s*YouTube$", "", _meta(html, "og:title"))
    if not cid:
        return {"state": "unknown"}
    out = {"state": "valid", "name": name or h, "avatar": _https(_meta(html, "og:image")), "url": PAGE_URL["youtube"].format(h=h), "channel_id": cid.group(1)}
    st2, feed = await _get("youtube", "https://www.youtube.com/feeds/videos.xml?channel_id=" + cid.group(1))
    if st2 == 200:
        m = re.search(r"<yt:videoId>([\w-]{11})</yt:videoId>\s*<yt:channelId>[^<]*</yt:channelId>\s*<title>([^<]*)</title>", feed)
        if m:
            out.update({"title": _unesc(m.group(2))[:200], "thumb": f"https://i.ytimg.com/vi/{m.group(1)}/hqdefault.jpg", "url": f"https://www.youtube.com/watch?v={m.group(1)}"})
    return out


async def _twitch_auth(w):
    cid, sec = w.cfg("TWITCH_CLIENT_ID"), w.cfg("TWITCH_CLIENT_SECRET")
    if not cid or not sec:
        return None
    if _TW["token"] and time.time() < _TW["exp"]:
        return cid, _TW["token"]
    try:
        st, text = await H("http")("POST", "https://id.twitch.tv/oauth2/token", {"Content-Type": "application/x-www-form-urlencoded"},
                                    f"client_id={cid}&client_secret={sec}&grant_type=client_credentials")
        j = json.loads(text) if st == 200 else {}
        _TW["token"], _TW["exp"] = j.get("access_token", ""), time.time() + int(j.get("expires_in", 3600)) - 120
    except Exception:
        return None
    return (cid, _TW["token"]) if _TW["token"] else None


async def _twitch(w, h):
    auth = await _twitch_auth(w)
    if not auth:
        return {"state": "unknown", "why": "Twitch checks need Rex's owner to switch Twitch on."}
    hd = {"Client-Id": auth[0], "Authorization": "Bearer " + auth[1]}
    st, text = await _get("twitch", "https://api.twitch.tv/helix/users?login=" + h, hd)
    if st == 401:
        _TW["token"] = ""
    if st != 200:
        return {"state": "unknown"}
    try:
        u = (json.loads(text).get("data") or [None])[0]
    except Exception:
        return {"state": "unknown"}
    if not u:
        return {"state": "invalid"}
    out = {"state": "valid", "name": u.get("display_name") or h, "avatar": _https(u.get("profile_image_url")), "url": PAGE_URL["twitch"].format(h=h)}
    st2, t2 = await _get("twitch", "https://api.twitch.tv/helix/streams?user_login=" + h, hd)
    try:
        s = (json.loads(t2).get("data") or [None])[0] if st2 == 200 else None
    except Exception:
        s = None
    if s:
        out.update({"live": True, "title": (s.get("title") or "")[:200], "thumb": _https((s.get("thumbnail_url") or "").replace("{width}", "1280").replace("{height}", "720"))})
        return out
    st3, t3 = await _get("twitch", "https://api.twitch.tv/helix/videos?first=1&user_id=" + str(u.get("id")), hd)
    try:
        v = (json.loads(t3).get("data") or [None])[0] if st3 == 200 else None
    except Exception:
        v = None
    if v:
        out.update({"title": (v.get("title") or "")[:200], "thumb": _https((v.get("thumbnail_url") or "").replace("%{width}", "1280").replace("%{height}", "720"))})
    return out


async def _tiktok(w, h):
    st, html = await _get("tiktok", PAGE_URL["tiktok"].format(h=h))
    if st == 404:
        return {"state": "invalid"}
    if st != 200:
        return {"state": "unknown"}
    m = re.search(r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html, re.S)
    try:
        scope = json.loads(m.group(1)).get("__DEFAULT_SCOPE__", {}).get("webapp.user-detail", {}) if m else {}
    except Exception:
        scope = {}
    code = scope.get("statusCode")
    user = (scope.get("userInfo") or {}).get("user") or {}
    if user.get("uniqueId"):
        out = {"state": "valid", "name": user.get("nickname") or user["uniqueId"], "avatar": _https(user.get("avatarLarger") or user.get("avatarMedium")),
               "url": PAGE_URL["tiktok"].format(h=h), "live": bool(user.get("roomId") and str(user.get("roomId")) != "0")}
        ids = sorted(set(re.findall(r'/video/(\d{15,22})', html)), key=int, reverse=True)   # newest first: ids grow with time, so a pinned old video isn't "latest"
        if ids:
            out["url"] = f"https://www.tiktok.com/@{h}/video/{ids[0]}"
            st2, text = await _get("tiktok", "https://www.tiktok.com/oembed?url=" + out["url"])
            try:
                j = json.loads(text) if st2 == 200 else {}
            except Exception:
                j = {}
            if j.get("thumbnail_url"):
                out.update({"title": str(j.get("title") or "")[:200], "thumb": _https(j["thumbnail_url"])})
        return out
    if code in (10221, 10202, 10201):
        return {"state": "invalid"}
    return {"state": "unknown"}


async def _kick(w, h):
    st, text = await _get("kick", "https://kick.com/api/v2/channels/" + h.lower())
    if st == 404:
        return {"state": "invalid"}
    if st != 200:
        return {"state": "unknown"}
    try:
        j = json.loads(text)
    except Exception:
        return {"state": "unknown"}
    user = j.get("user") or {}
    out = {"state": "valid", "name": user.get("username") or h, "avatar": _https(user.get("profile_pic")), "url": PAGE_URL["kick"].format(h=h)}
    ls = j.get("livestream")
    prev = (j.get("previous_livestreams") or [None])[0]
    src = ls or prev
    if src:
        out["live"] = bool(ls)
        out["title"] = str(src.get("session_title") or "")[:200]
        th = src.get("thumbnail")
        out["thumb"] = _https(th.get("url") if isinstance(th, dict) else th)
    return out


async def check(w, platform, handle, guild_id="", user_id=""):
    p = PLATFORMS.get(platform)
    if not p:
        return {"state": "badformat"}
    h = clean_handle(platform, handle)
    if not h:
        return {"state": "badformat"}
    key = platform + ":" + h.lower()
    c = _CACHE.get(key)
    if c and time.time() - c[0] < TTL:
        return c[1]
    if H("rate_limited")("crx:g:" + str(guild_id), 300, 3600):
        return {"state": "unknown", "why": "Too many checks for this server. Try again in a while."}
    out = await {"youtube": _youtube, "twitch": _twitch, "tiktok": _tiktok, "kick": _kick}[platform](w, h)
    out["handle"] = h
    if out.get("state") != "unknown":
        if len(_CACHE) > 500:
            _CACHE.clear()
        _CACHE[key] = (time.time(), out)
    return out


def clean_creators(raw, guild, label, spec, gen_id):
    """Validate the list of followed creators sent by the browser. Raises ValueError with a readable message."""
    limit = int(spec.get("maxitems", 30))
    if not isinstance(raw, list) or len(raw) > limit:
        raise ValueError(f"{label} can have at most {limit} creators.")
    roles = {r["id"] for r in guild.get("roles", [])}
    chans = {c["id"] for c in guild.get("channels", []) if c.get("type") in ("text", "announcement")}
    out, seen = [], set()
    for item in raw:
        if not isinstance(item, dict) or item.get("platform") not in PLATFORMS:
            raise ValueError(f"{label}: pick a platform for every creator.")
        plat = item["platform"]
        h = clean_handle(plat, item.get("handle"))
        if not h:
            raise ValueError(f"{label}: '{str(item.get('handle'))[:30]}' isn't a valid {PLATFORMS[plat]['label']} name.")
        if (plat, h.lower()) in seen:
            raise ValueError(f"{label}: {PLATFORMS[plat]['label']} {h} is listed twice.")
        seen.add((plat, h.lower()))
        cid = item.get("id") if isinstance(item.get("id"), str) and re.match(r"^[a-f0-9]{8}$", item["id"]) else gen_id()
        col = str(item.get("color") or "")
        role, chan = str(item.get("role") or ""), str(item.get("channel") or "")
        if role and role not in roles:
            raise ValueError(f"{label}: a chosen role no longer exists.")
        if chan and chan not in chans:
            raise ValueError(f"{label}: a chosen channel no longer exists.")
        out.append({
            "id": cid, "platform": plat, "handle": h, "name": clean_str(item.get("name"), 80),
            "avatar": _https(item.get("avatar")), "enabled": bool(item.get("enabled", True)),
            "live": bool(item.get("live", True)) and "live" in PLATFORMS[plat]["events"], "video": bool(item.get("video", True)) and "video" in PLATFORMS[plat]["events"],
            "live_message": str(item.get("live_message") or "")[:200], "video_message": str(item.get("video_message") or "")[:200],
            "desc": str(item.get("desc") or "")[:300], "color": col if HEX.match(col) else "", "role": role, "channel": chan,
            "title_desc": bool(item.get("title_desc", True)),
        })
    return out
