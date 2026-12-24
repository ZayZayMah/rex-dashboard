"""Rex AI rules - the shared, Discord-free part: what a rule looks like and how a rule is cleaned.

This exact file also lives in the website repo (src/airules_core.py). The website uses it to check what the AI wrote and what the
dashboard sends; the bot uses it to check again before anything is saved or run. Keep both copies identical.

A rule is plain data:
  {"id": "r_ab12cd34", "name": "Minecraft role", "source": "the sentence the owner wrote", "enabled": true, "mode": "test" | "live",
   "on": "message" | "join" | "update",              # update = a member's status, server tag, name or roles changed
   "all": [condition, ...],                          # every condition must match (use {"type": "any", "of": [...]} for "or")
   "do": [action, ...],                              # done in order
   "only_channels": [ids], "skip_channels": [ids], "skip_roles": [ids], "cooldown": 60}
"""
import re
import secrets

MAX_RULES = 500
SENS = ("low", "normal", "high")
EVENTS = ("message", "join", "update")
ID_RE = re.compile(r"^\d{15,22}$")
RULE_ID_RE = re.compile(r"^r_[a-z0-9]{6,12}$")

# type -> (label, fields). Field kinds: words, int(min,max), role, bool, text(max), sens, question(max), cond(list)
CONDITIONS = {
    "contains": ("Message contains", {"words": ("words", 40), "whole": ("bool",)}),
    "has_link": ("Message has a link", {}),
    "has_invite": ("Message has a Discord invite", {}),
    "mentions_gte": ("Mentions at least N people", {"n": ("int", 1, 50)}),
    "has_attachment": ("Message has a file or picture", {}),
    "caps_gte": ("Mostly CAPITALS (percent)", {"pct": ("int", 50, 100)}),
    "length_gte": ("Message is at least N characters", {"n": ("int", 1, 4000)}),
    "account_age_lt": ("Account younger than N days", {"days": ("int", 0, 3650)}),
    "member_age_lt": ("Joined less than N days ago", {"days": ("int", 0, 3650)}),
    "has_role": ("Has the role", {"role": ("role",)}),
    "lacks_role": ("Does not have the role", {"role": ("role",)}),
    "status_contains": ("Custom status contains", {"words": ("words", 40)}),
    "tag_contains": ("Server tag contains", {"words": ("words", 40)}),
    "has_server_tag": ("Wears any server tag", {}),
    "username_contains": ("Name contains", {"words": ("words", 40)}),
    "ai": ("The AI judges that", {"question": ("question", 220), "sure": ("sens",)}),
    "any": ("Any of these", {"of": ("cond",)}),
    "not": ("None of these", {"of": ("cond",)}),
}
ACTIONS = {
    "add_role": ("Give the role", {"role": ("role",)}),
    "remove_role": ("Take the role away", {"role": ("role",)}),
    "delete_message": ("Delete the message", {}),
    "delete_recent": ("Delete their messages from the last N hours", {"hours": ("int", 1, 336)}),
    "timeout": ("Time them out for N minutes", {"minutes": ("int", 1, 40320)}),
    "dm": ("Send them a private message", {"text": ("text", 500)}),
    "reply": ("Reply in the channel", {"text": ("text", 500), "delete_after": ("int", 0, 3600)}),
    "log": ("Write a note in the log", {"text": ("text", 300)}),
    "kick": ("Kick them", {"confirm": ("bool",)}),
    "ban": ("Ban them", {"confirm": ("bool",), "delete_hours": ("int", 0, 168)}),
}
PUNISH = {"delete_message", "delete_recent", "timeout", "kick", "ban"}      # never aimed at staff, the server owner, bots or Rex owners
AI_ONLY_MESSAGE = {"delete_message", "reply"}                                # need a message to act on (not on join / update)
NEEDS_MESSAGE = {"contains", "has_link", "has_invite", "mentions_gte", "has_attachment", "caps_gte", "length_gte"}
MAX_DEPTH = 3


def new_id():
    return "r_" + secrets.token_hex(4)


def _clip(v, n):
    return " ".join(str(v if v is not None else "").split())[:n]


def _words(v, maxn):
    if isinstance(v, str):
        v = [x for x in re.split(r"[,\n]", v)]
    out = []
    for x in (v if isinstance(v, list) else []):
        s = _clip(x, 40).lower()
        if s and s not in out:
            out.append(s)
    if not out:
        raise ValueError("needs at least one word")
    return out[:maxn]


def _field(spec, v, label):
    kind = spec[0]
    if kind == "words":
        return _words(v, spec[1])
    if kind == "int":
        if isinstance(v, bool):
            raise ValueError(f"{label} must be a number")
        try:
            n = int(float(v))
        except (TypeError, ValueError):
            raise ValueError(f"{label} must be a number")
        if not spec[1] <= n <= spec[2]:
            raise ValueError(f"{label} must be between {spec[1]} and {spec[2]}")
        return n
    if kind == "role":
        s = str(v or "")
        if not ID_RE.match(s):
            raise ValueError(f"{label} needs a role")
        return s
    if kind == "bool":
        return bool(v)
    if kind == "text":
        s = _clip(v, spec[1]) if "\n" not in str(v or "") else str(v)[:spec[1]].strip()
        if not s:
            raise ValueError(f"{label} needs some text")
        return s
    if kind == "question":
        s = _clip(v, spec[1])
        if len(s) < 6:
            raise ValueError("the AI question is too short")
        return s
    if kind == "sens":
        return v if v in SENS else "normal"
    raise ValueError(f"bad field {label}")


def clean_cond(raw, depth=0):
    if not isinstance(raw, dict) or raw.get("type") not in CONDITIONS or depth > MAX_DEPTH:
        raise ValueError("unknown condition")
    t = raw["type"]
    out = {"type": t}
    for name, spec in CONDITIONS[t][1].items():
        if spec[0] == "cond":
            items = raw.get(name)
            if isinstance(items, dict):
                items = [items]
            if not isinstance(items, list) or not 1 <= len(items) <= 8:
                raise ValueError(f"'{t}' needs 1-8 conditions inside")
            out[name] = [clean_cond(x, depth + 1) for x in items]
        else:
            out[name] = _field(spec, raw.get(name), f"{CONDITIONS[t][0]}: {name}")
    return out


def clean_action(raw):
    if not isinstance(raw, dict) or raw.get("type") not in ACTIONS:
        raise ValueError("unknown action")
    t = raw["type"]
    out = {"type": t}
    for name, spec in ACTIONS[t][1].items():
        if name == "delete_after" or name == "delete_hours":
            out[name] = _field(spec, raw.get(name) or 0, name)
        elif name == "confirm":
            out[name] = bool(raw.get("confirm"))
        else:
            out[name] = _field(spec, raw.get(name), f"{ACTIONS[t][0]}: {name}")
    return out


def _ids(v, maxn=50):
    out = []
    for x in (v if isinstance(v, list) else []):
        s = str(x)
        if ID_RE.match(s) and s not in out:
            out.append(s)
    return out[:maxn]


def _uses_message(conds):
    for c in conds:
        if c["type"] in NEEDS_MESSAGE:
            return True
        if "of" in c and _uses_message(c["of"]):
            return True
    return False


def clean_rule(raw):
    """Returns the cleaned rule or raises ValueError with a sentence meant for the owner."""
    if not isinstance(raw, dict):
        raise ValueError("rule is not an object")
    name = _clip(raw.get("name"), 60) or "Untitled rule"
    ev = raw.get("on") if raw.get("on") in EVENTS else "message"
    conds = raw.get("all")
    if isinstance(conds, dict):
        conds = [conds]
    conds = conds if isinstance(conds, list) else []
    if len(conds) > 12:
        raise ValueError(f"'{name}': too many conditions (12 at most)")
    try:
        conds = [clean_cond(c) for c in conds]
        acts = raw.get("do")
        acts = acts if isinstance(acts, list) else []
        if not 1 <= len(acts) <= 8:
            raise ValueError("needs 1-8 actions")
        acts = [clean_action(a) for a in acts]
    except ValueError as e:
        raise ValueError(f"'{name}': {e}")
    if not conds and ev == "message":
        raise ValueError(f"'{name}': a message rule needs at least one condition, or it would hit every message")
    if ev != "message":
        if _uses_message(conds):
            raise ValueError(f"'{name}': message conditions only work on message rules")
        bad = [a["type"] for a in acts if a["type"] in AI_ONLY_MESSAGE]
        if bad:
            raise ValueError(f"'{name}': '{bad[0]}' needs a message, so it only works on message rules")
    unconfirmed = any(a["type"] in ("kick", "ban") and not a["confirm"] for a in acts)      # the owner must tick the box on that rule first
    rid = raw.get("id") if RULE_ID_RE.match(str(raw.get("id") or "")) else new_id()
    try:
        cooldown = max(0, min(86400, int(raw.get("cooldown", 60))))
    except (TypeError, ValueError):
        cooldown = 60
    return {"id": rid, "name": name, "source": _clip(raw.get("source"), 500), "enabled": bool(raw.get("enabled", True)) and not unconfirmed, "needs_confirm": unconfirmed,
            "mode": "live" if raw.get("mode") == "live" and not unconfirmed else "test", "on": ev, "all": conds, "do": acts,
            "only_channels": _ids(raw.get("only_channels")), "skip_channels": _ids(raw.get("skip_channels")),
            "skip_roles": _ids(raw.get("skip_roles")), "cooldown": cooldown,
            "hits": max(0, int(raw.get("hits") or 0)) if str(raw.get("hits") or "0").isdigit() else 0}


def clean_rules(raw, strict=True):
    """strict=True raises on the first bad rule (used when saving); strict=False skips bad ones (used when running)."""
    if not isinstance(raw, list):
        if strict and raw not in (None, ""):
            raise ValueError("rules must be a list")
        return []
    out, seen = [], set()
    for r in raw[:MAX_RULES]:
        try:
            c = clean_rule(r)
        except ValueError:
            if strict:
                raise
            continue
        if c["id"] in seen:
            c["id"] = new_id()
        seen.add(c["id"])
        out.append(c)
    return out


def uses_ai(rule):
    def walk(cs):
        for c in cs:
            if c["type"] == "ai" or ("of" in c and walk(c["of"])):
                return True
        return False
    return walk(rule.get("all") or [])


def needs_presence(rule):
    """Status checks only work while Discord's Presence intent is on for the bot."""
    def walk(cs):
        for c in cs:
            if c["type"] == "status_contains" or ("of" in c and walk(c["of"])):
                return True
        return False
    return walk(rule.get("all") or [])
