"""Owner agent (Discord: ONLY when a Rex owner pings @Rex). The bot sends the question, what it can see, and the list of tools it can run; this
turns that into a plan: {"say": text, "actions": [{"tool": name, "args": {...}}], "done": bool}. The bot validates every action itself (owner check,
permissions, confirmation buttons) - nothing here can act on Discord. Also sends and checks the email codes used to confirm sensitive actions."""
import hashlib
import hmac
import re
import secrets


def token_hash(t):
    return hashlib.sha256(t.encode()).hexdigest()


def safe_equal(a, b):
    return hmac.compare_digest(str(a).encode(), str(b).encode())

AGENT_PROMPT = """You are Rex's owner assistant. You talk to a Rex OWNER (the person who runs the Rex Discord bot) who pinged you in a Discord server. You can run the tools listed under TOOLS to do what they ask, in any server.

Reply with ONE JSON object only:
{"say": "short message to the owner, plain, 1-3 sentences", "actions": [{"tool": "name", "args": {...}}], "done": true or false}

RULES
- Use only the tools listed. Never invent tools or arguments. Use exact values from CONTEXT (ids, names, role ids).
- "actions" run in order. Put read-only tools (info, list) first if you need their results; then set "done": false so you are called again with the RESULTS and can finish. When you have everything and no more actions are needed, set "done": true and put the answer in "say".
- People can be written as a mention (<@id>), an id, or a name. Resolve names with the find_member tool if the id is not in CONTEXT. The text "@test" or "test" means a member called test.
- If you need to know something you cannot find out with a tool, ask ONE short question in "say" with no actions and done true.
- Sensitive things (ban, kick, blacklist, leave a server, take or give a plan, admin roles, deleting, anything permanent) are fine to request: the bot asks the owner to confirm. Just request them; do not ask "are you sure" yourself.
- When asked to give a role, "the best role" means the highest role Rex is able to give (see CONTEXT roles, already sorted best first). Never invent role ids.
- "forever" or "permanently" for a plan means days = 0.
- If the owner attached a file, its details are under FILES. For picture jobs (avatar, banner), use the attachment's url from FILES. For text files, the content is shown; use it as instructed.
- If the request is not possible with the tools, say so briefly and say what you can do instead.
- No markdown headings, no emojis in "say", no apologies."""


def _clip(v, n):
    return str(v or "")[:n]


async def plan(w, raw):
    import ai
    q = _clip(raw.get("question"), 1500)
    if not q:
        return {"ok": False, "reason": "empty"}
    ctx = _clip(raw.get("context"), 6000)
    tools = _clip(raw.get("tools"), 6000)
    files = _clip(raw.get("files"), 8000)
    results = _clip(raw.get("results"), 6000)
    hist = raw.get("history") if isinstance(raw.get("history"), list) else []
    msgs = [{"role": "system", "content": AGENT_PROMPT + "\n\nTOOLS\n" + tools + "\n\nCONTEXT\n" + ctx + ("\n\nFILES\n" + files if files else "")}]
    for m in hist[-8:]:
        if isinstance(m, dict) and m.get("text"):
            msgs.append({"role": "user" if m.get("who") == "owner" else "assistant", "content": _clip(m["text"], 500)})
    msgs.append({"role": "user", "content": q + ("\n\nRESULTS OF YOUR LAST ACTIONS:\n" + results if results else "")})
    j, _spent, last = await ai.run_json(w.env, msgs, 1200, 0.1)
    if not isinstance(j, dict):
        return {"ok": False, "reason": "no_json", "detail": _clip(last, 160)}
    acts = []
    for a in (j.get("actions") if isinstance(j.get("actions"), list) else [])[:8]:
        if isinstance(a, dict) and isinstance(a.get("tool"), str) and re.fullmatch(r"[a-z_]{2,40}", a["tool"]):
            acts.append({"tool": a["tool"], "args": a.get("args") if isinstance(a.get("args"), dict) else {}})
    return {"ok": True, "say": _clip(j.get("say"), 1200), "actions": acts, "done": bool(j.get("done", not acts))}


def _mask(e):
    name, _, dom = e.partition("@")
    host, _, tld = dom.rpartition(".")
    return (name[:1] + "•••@" + host[:1] + "•••." + tld) if name and host else "your email"


async def confirm_send(w, raw):
    """Email a 6-digit code to the owner's own address. The address never leaves the Worker; only a masked version goes back."""
    import features
    uid = str(raw.get("owner") or "")
    if uid not in w.owner_ids():
        return {"ok": False, "reason": "not_owner"}
    aid = re.sub(r"[^A-Za-z0-9_-]", "", str(raw.get("action") or ""))[:40]
    if not aid:
        return {"ok": False, "reason": "bad_request"}
    rec = await w.get_user(uid) or {}
    addr = rec.get("e") or ""
    g = await features._gmail(w)
    if not addr:
        return {"ok": False, "reason": "no_email", "message": "I don't have an email for you yet. Log in to the website once (with your email verified on Discord) and try again."}
    if not g:
        return {"ok": False, "reason": "no_mailer", "message": "Email sending isn't connected on the website."}
    code = "%06d" % (secrets.randbelow(1000000))
    await w.store.put("ocode:" + aid, {"h": token_hash(aid + ":" + code), "o": uid, "tries": 0}, ttl=600)
    what = _clip(raw.get("summary"), 160).replace("<", "").replace(">", "")
    html = ("<div style='font-family:system-ui,Segoe UI,sans-serif;max-width:460px;margin:auto;padding:24px'>"
            "<h2 style='margin:0 0 8px'>Confirm a Rex action</h2><p style='color:#444'>" + what + "</p>"
            "<p style='font-size:34px;letter-spacing:8px;font-weight:700;margin:18px 0'>" + code + "</p>"
            "<p style='color:#666;font-size:13px'>This code lasts 10 minutes. If you did not ask for this, ignore this email and do not share the code.</p></div>")
    text = "Confirm a Rex action: " + what + "\nCode: " + code + "\nLasts 10 minutes. Ignore this email if it wasn't you."
    st, _ = await features._gmail_send(w, g, features.build_mime(g["addr"], addr, "Your Rex confirmation code", html, text, "mailto:" + g["addr"]))
    return {"ok": st == 200, "masked": _mask(addr), "reason": None if st == 200 else "send_failed"}


async def confirm_check(w, raw):
    uid = str(raw.get("owner") or "")
    aid = re.sub(r"[^A-Za-z0-9_-]", "", str(raw.get("action") or ""))[:40]
    code = re.sub(r"\D", "", str(raw.get("code") or ""))[:6]
    rec = await w.store.get("ocode:" + aid) if aid else None
    if not rec or rec.get("o") != uid or uid not in w.owner_ids():
        return {"ok": False, "reason": "expired"}
    if rec.get("tries", 0) >= 5:
        await w.store.delete("ocode:" + aid)
        return {"ok": False, "reason": "too_many"}
    if len(code) == 6 and safe_equal(rec["h"], token_hash(aid + ":" + code)):
        await w.store.delete("ocode:" + aid)
        return {"ok": True}
    rec["tries"] = rec.get("tries", 0) + 1
    await w.store.put("ocode:" + aid, rec, ttl=600)
    return {"ok": False, "reason": "wrong", "left": 5 - rec["tries"]}
