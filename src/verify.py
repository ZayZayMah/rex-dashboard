"""Email identity check for sensitive changes (anti-raid, security, bot gate).

Flow: a save touches a sensitive setting -> the Worker asks for a check -> a 6-digit code is emailed to the person's own
address -> they type it -> a 15-minute proof is stored, so one check covers a batch of changes. The address never leaves the Worker.
If the person has no email on file, or email sending isn't connected, the check is skipped (so nobody is locked out).
The email wording is editable by the owners (KV 'verifytpl') with variables {code} {expiry} {changes} {name} {server}.
"""
import re
import secrets
from agent import token_hash, safe_equal, _mask

SENSITIVE_RE = re.compile(r"^(guard_|bot_gate_|priority_raid_|ultra_options\.(raid|auto)|appeals_enabled$|msgs_sensitive$)")
CODE_TTL, PROOF_TTL = 600, 900
DEFAULT_TPL = {
    "subject": "{code} is your Rex confirmation code",
    "title": "Confirm this change",
    "intro": "Hi {name}, someone (hopefully you) is changing {changes} on {server}. Enter this code on the website to confirm it's you.",
    "footer": "This code expires in {expiry}. If this wasn't you, ignore this email and don't share the code.",
}


def sensitive_keys(keys):
    return [k for k in keys if SENSITIVE_RE.match(str(k))]


async def get_tpl(w):
    t = await w.store.get("verifytpl") or {}
    return {k: (str(t.get(k)) if t.get(k) else v) for k, v in DEFAULT_TPL.items()}


def _fill(s, v):
    return re.sub(r"\{(\w+)\}", lambda m: v.get(m.group(1), m.group(0)), s)


def _esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


async def needs_check(w, session, keys):
    """True when this person must enter a code before changing these settings."""
    import features
    if not sensitive_keys(keys):
        return False
    uid = session["user"]["id"]
    if await w.store.get("vproof:" + uid):
        return False
    rec = await w.get_user(uid) or {}
    if not rec.get("e") or not await features._gmail(w):
        return False
    return True


async def send(w, session, changes_text, server=""):
    import features
    uid = session["user"]["id"]
    rec = await w.get_user(uid) or {}
    addr = rec.get("e") or ""
    g = await features._gmail(w)
    if not addr or not g:
        return {"ok": False, "reason": "no_email"}
    code = "%06d" % secrets.randbelow(1000000)
    await w.store.put("vcode:" + uid, {"h": token_hash(uid + ":" + code), "tries": 0}, ttl=CODE_TTL)
    t = await get_tpl(w)
    v = {"code": code, "expiry": "10 minutes", "changes": (changes_text or "a protection setting")[:160], "name": session["user"].get("name", "there")[:40], "server": (server or "your server")[:60]}
    html = ("<div style='font-family:system-ui,Segoe UI,sans-serif;max-width:480px;margin:0 auto;padding:20px;box-sizing:border-box'>"
            "<h2 style='margin:0 0 10px;font-size:20px'>" + _esc(_fill(t["title"], v)) + "</h2>"
            "<p style='color:#444;line-height:1.5;margin:0 0 16px'>" + _esc(_fill(t["intro"], v)) + "</p>"
            "<p style='font-family:ui-monospace,Menlo,Consolas,monospace;font-size:32px;letter-spacing:6px;font-weight:700;margin:0 0 16px;word-break:break-all'>" + code + "</p>"
            "<p style='color:#666;font-size:13px;line-height:1.5;margin:0'>" + _esc(_fill(t["footer"], v)) + "</p></div>")
    text = _fill(t["title"], v) + "\n" + _fill(t["intro"], v) + "\nCode: " + code + "\n" + _fill(t["footer"], v)
    st, _ = await features._gmail_send(w, g, features.build_mime(g["addr"], addr, _fill(t["subject"], v), html, text, "mailto:" + g["addr"]))
    return {"ok": st == 200, "masked": _mask(addr), "reason": None if st == 200 else "send_failed"}


async def check(w, session, code):
    uid = session["user"]["id"]
    code = re.sub(r"\D", "", str(code or ""))[:6]
    rec = await w.store.get("vcode:" + uid)
    if not rec:
        return {"ok": False, "reason": "expired"}
    if rec.get("tries", 0) >= 5:
        await w.store.delete("vcode:" + uid)
        return {"ok": False, "reason": "too_many"}
    if len(code) == 6 and safe_equal(rec["h"], token_hash(uid + ":" + code)):
        await w.store.delete("vcode:" + uid)
        await w.store.put("vproof:" + uid, {"ok": 1}, ttl=PROOF_TTL)
        return {"ok": True}
    rec["tries"] = rec.get("tries", 0) + 1
    await w.store.put("vcode:" + uid, rec, ttl=CODE_TTL)
    return {"ok": False, "reason": "wrong", "left": 5 - rec["tries"]}
