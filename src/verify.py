"""Email identity check for sensitive changes (anti-raid, security, bot gate).

Flow: a save touches a sensitive setting -> the Worker asks for a check -> a 6-digit code is emailed to the person's own
address -> they type it -> a 15-minute proof is stored, so one check covers a batch of changes. The address never leaves the Worker.
If the person has no email on file, or email sending isn't connected, the check is skipped (so nobody is locked out).
The email wording is editable by the owners (KV 'verifytpl') with variables {code} {expiry} {changes} {name} {server}.
The look follows the website theme (normal / halloween / christmas) unless the owners pin one in the template.
"""
import json
import re
import secrets
from agent import token_hash, safe_equal, _mask

SENSITIVE_RE = re.compile(r"^(guard_|bot_gate_|priority_raid_|ultra_options\.(raid|auto)|appeals_enabled$|msgs_sensitive$)")
CODE_TTL, PROOF_TTL = 600, 900
THEME_CHOICES = ("auto", "normal", "halloween", "christmas")
VARS = ["code", "expiry", "changes", "name", "server"]
DEFAULT_TPL = {
    "subject": "{code} is your Rex confirmation code",
    "title": "Confirm this change",
    "intro": "Hi {name}, someone (hopefully you) is changing {changes} on {server}. Enter this code on the website to confirm it's you.",
    "label": "Your confirmation code",
    "footer": "This code expires in {expiry}. If this wasn't you, ignore this email and don't share the code.",
    "theme": "auto",
}
# The second code email: owners confirming an action (from the Discord owner tools / the AI agent). Variables {code} {reason} {expiry} {name}.
OWNER_TPL = {
    "subject": "{code} is your Rex owner confirmation code",
    "title": "Confirm a Rex action",
    "intro": "Hi {name}, to go ahead with this: {reason}",
    "label": "Your confirmation code",
    "footer": "This code lasts {expiry}. If you did not ask for this, ignore this email and do not share the code.",
    "theme": "auto",
}
OWNER_VARS = ["code", "reason", "expiry", "name"]
OWNER_SAMPLE = {"code": "482913", "reason": "Give Rex Ultra to My Cool Server for 30 days", "expiry": "10 minutes", "name": "Alex"}


def kind_of(k):
    """(store key, defaults, variable names, sample values) for a code-email kind."""
    if k == "owner":
        return "ownercodetpl", OWNER_TPL, OWNER_VARS, OWNER_SAMPLE
    return "verifytpl", DEFAULT_TPL, VARS, SAMPLE


# Colours match the website themes (the same palettes the saved emails use).
PALS = {
    "normal": {"bg": "#050a14", "card": "#0a1222", "head": "#12264a", "line": "#22407a", "title": "#ffffff", "text": "#c7d2ea", "muted": "#8593b3", "accent": "#2f8cff", "on": "#ffffff", "font": "'Poppins','Segoe UI',Arial,sans-serif", "deco": ""},
    "halloween": {"bg": "#0b0612", "card": "#160d20", "head": "#24102f", "line": "#5a2f1a", "title": "#f6ead8", "text": "#d4c3e0", "muted": "#9a88ad", "accent": "#ff7a00", "on": "#1a0900", "font": "Georgia,'Times New Roman',serif", "deco": "🎃 "},
    "christmas": {"bg": "#07120d", "card": "#0f2219", "head": "#132b20", "line": "#35604a", "title": "#f5f0e2", "text": "#bac6b8", "muted": "#84978b", "accent": "#d9b45f", "on": "#1d1503", "font": "Georgia,'Times New Roman',serif", "deco": "✦ "},
}
SAMPLE = {"code": "482913", "expiry": "10 minutes", "changes": "Anti Raid", "name": "Alex", "server": "My Cool Server"}


def sensitive_keys(keys):
    return [k for k in keys if SENSITIVE_RE.match(str(k))]


async def get_tpl(w, kind="verify"):
    key, defaults, _, _ = kind_of(kind)
    t = await w.store.get(key) or {}
    out = {k: (str(t.get(k)) if t.get(k) else v) for k, v in defaults.items()}
    if out["theme"] not in THEME_CHOICES:
        out["theme"] = "auto"
    return out


async def pick_theme(w, t):
    """Pinned theme wins; otherwise whatever theme the website is in right now."""
    if t.get("theme") in PALS:
        return t["theme"]
    try:
        cur = (await w.get_site()).get("theme")
    except Exception:
        cur = None
    return cur if cur in PALS else "normal"


def build_html(t, v, theme, origin=""):
    """The email body. Table layout and inline styles so Gmail, Apple Mail and Outlook all draw it the same."""
    p = PALS.get(theme) or PALS["normal"]
    f = _fill
    logo = (origin.rstrip("/") + "/img/rex-logo.png") if origin else ""
    head = ("<img src='" + logo + "' width='44' height='44' alt='Rex' style='display:block;border:0;border-radius:12px;margin:0 auto 12px'>") if logo else ""
    return (
        "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<meta name='color-scheme' content='dark'><meta name='supported-color-schemes' content='dark'></head>"
        "<body style='margin:0;padding:0;background:" + p["bg"] + "'>"
        "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' bgcolor='" + p["bg"] + "' style='background:" + p["bg"] + "'><tr><td align='center' style='padding:28px 12px'>"
        "<table role='presentation' width='520' cellpadding='0' cellspacing='0' border='0' bgcolor='" + p["card"] + "' style='width:520px;max-width:100%;background:" + p["card"] + ";border:1px solid " + p["line"] + ";border-radius:18px;border-collapse:separate;overflow:hidden;font-family:" + p["font"] + "'>"
        "<tr><td align='center' bgcolor='" + p["head"] + "' style='background:" + p["head"] + ";padding:26px 24px 20px;border-bottom:3px solid " + p["accent"] + "'>" + head +
        "<div style='font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:" + p["accent"] + ";font-weight:700'>" + p["deco"] + "Rex security" + "</div>"
        "<h1 style='margin:8px 0 0;font-size:24px;line-height:1.25;color:" + p["title"] + "'>" + _esc(f(t["title"], v)) + "</h1></td></tr>"
        "<tr><td style='padding:26px 28px 8px'><p style='margin:0 0 20px;font-size:15px;line-height:1.6;color:" + p["text"] + "'>" + _esc(f(t["intro"], v)) + "</p>"
        "<div style='font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:" + p["muted"] + ";margin:0 0 8px;text-align:center'>" + _esc(f(t["label"], v)) + "</div>"
        "<div style='background:" + p["bg"] + ";border:1px solid " + p["accent"] + ";border-radius:14px;padding:16px 10px;text-align:center;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:36px;letter-spacing:10px;font-weight:700;color:" + p["accent"] + ";word-break:break-all'>" + _esc(v["code"]) + "</div></td></tr>"
        "<tr><td style='padding:18px 28px 26px'><p style='margin:0;font-size:13px;line-height:1.6;color:" + p["muted"] + "'>" + _esc(f(t["footer"], v)) + "</p></td></tr>"
        "</table></td></tr></table></body></html>")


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


async def send(w, session, changes_text, server="", origin=""):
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
    if not origin:
        try:
            origin = w.site_origins()[0] or ""
        except Exception:
            origin = ""
    saved = await render_saved(w, "verify", v, origin)
    if saved:
        subject, html, text = saved
    else:
        html = build_html(t, v, await pick_theme(w, t), origin)
        text = _fill(t["title"], v) + "\n" + _fill(t["intro"], v) + "\nCode: " + code + "\n" + _fill(t["footer"], v)
        subject = _fill(t["subject"], v)
    st, _ = await features._gmail_send(w, g, features.build_mime(g["addr"], addr, subject, html, text, "mailto:" + g["addr"]))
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


# ---- the two code emails as saved emails in the email builder (Owner tools -> Email), locked: they can be edited and reset, never deleted
SYSTEM_IDS = {"verify": "c0de00000001", "owner": "c0de00000002"}
SYSTEM_NAMES = {"verify": "Verification code", "owner": "Owner confirmation"}
SAMPLE_ALL = {"code": "482913", "reason": "Give Rex Ultra to My Cool Server for 30 days", "expiry": "10 minutes", "changes": "Anti Raid", "name": "Alex", "server": "My Cool Server"}


def kind_of_id(tid):
    for k, v in SYSTEM_IDS.items():
        if v == tid:
            return k
    return None


def _lines(text, per=64):
    return max(1, sum(max(1, -(-len(part) // per)) for part in str(text).split("\n")))


def design_for(t):
    """A builder design that looks like the old form email, from its five texts."""
    def T(i, y, h, text, size, bold, color, x=40, wd=520):
        return {"id": i, "t": "text", "d": {"x": x, "y": y, "w": wd, "h": h}, "text": text, "size": size, "bold": bold, "color": color, "align": "center"}
    ih = _lines(t["intro"]) * 24 + 8
    y = 196
    els = [{"id": "logo", "t": "image", "d": {"x": 264, "y": 28, "w": 72, "h": 72}, "src": "{logo_url}", "alt": "Rex", "fit": "auto"},
           T("tag", 112, 22, "REX SECURITY", 12, True, "#2f8cff"), T("h1", 140, 44, t["title"], 26, True, "#ffffff"),
           T("intro", y, ih, t["intro"], 15, False, "#c7d2ea")]
    y += ih + 14
    els.append(T("lab", y, 20, t["label"], 12, True, "#8593b3"))
    y += 30
    els.append({"id": "box", "t": "rect", "d": {"x": 130, "y": y, "w": 340, "h": 76}, "bg": "#050a14", "radius": 14})
    els.append(T("code", y + 15, 46, "{code}", 36, True, "#2f8cff", 130, 340))
    y += 100
    els.append(T("foot", y, _lines(t["footer"], 76) * 20 + 8, t["footer"], 13, False, "#8593b3"))
    return {"v": 1, "w": 600, "bg": "#050a14", "page": "#0a1222", "color": "#eaf1ff", "link": "#5aa9ff", "radius": 22, "outer": 20, "dark": "off",
            "pre": t["subject"], "font": "arial", "els": els}


async def ensure_tpl(w, kind, reset=False):
    """Makes sure the saved email for this kind exists. First time it is built from the owner's current form wording, so nothing changes visually."""
    import features
    tid = SYSTEM_IDS[kind]
    cur = await w.store.get("email:tpl:" + tid)
    if cur and not reset:
        return cur
    t = dict(kind_of(kind)[1]) if reset else await get_tpl(w, kind)
    tpl = {"id": tid, "name": SYSTEM_NAMES[kind], "subject": t["subject"], "design": features._mail.clean_design(design_for(t)), "send_to": "target", "send_when": "manual",
           "when_at": "now", "at_time": "09:00", "enabled": False, "updated": features.H("now")(), "sent": int((cur or {}).get("sent", 0)), "system": kind}
    await w.store.put("email:tpl:" + tid, tpl)
    await features._index_put(w, tpl)
    return tpl


async def render_saved(w, kind, v, origin=""):
    """(subject, html, text) from the saved builder email, or None so the caller falls back to the plain form email."""
    try:
        import features
        tpl = await ensure_tpl(w, kind)
        vv = features._vars(w, origin, None, v.get("name"), v)
        doc, text = features._mail.render(features._mail.skin(tpl["design"], await features._site_theme(w)), vv, tpl["subject"])
        subject = features._mail.fill_vars(tpl["subject"], vv)
        if "{code}" in json.dumps(tpl["design"]) and str(v.get("code")) not in doc:
            return None                                   # the saved design lost its {code}: never send a code email without the code
        return subject, doc, text
    except Exception:
        return None
