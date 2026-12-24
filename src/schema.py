"""Settings-schema helpers.

The schema itself lives in the BOT (bot/rex_dashboard.py -> SECTIONS) and is pushed to
the website, so adding a setting never needs a website change. This module only
validates what the browser sends, using that pushed schema.
"""
import json
import re
import secrets

SNOWFLAKE = re.compile(r"^\d{15,25}$")
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
TIERS = ("free", "premium", "priority", "ultra")
TYPES = ("toggle", "text", "url", "number", "select", "channel", "role", "user", "tags", "tickettypes", "ticketpanels", "tpanels", "appealcfg", "applyforms", "roles", "builder", "card", "airules", "channels", "levelroles", "creators")
TEXT_KINDS = ("text", "announcement")


def clean_str(value, limit):
    if not isinstance(value, str):
        return ""
    return CONTROL.sub("", value).strip()[:limit]


def sanitize_schema(raw):
    """Validate a schema pushed by the bot. Returns a clean dict or raises ValueError."""
    if not isinstance(raw, dict) or not isinstance(raw.get("sections"), list):
        raise ValueError("schema must contain sections")
    out = {"v": int(raw.get("v") or 0), "sections": []}
    seen = set()
    for section in raw["sections"][:30]:
        if not isinstance(section, dict):
            continue
        sec = {
            "id": clean_str(section.get("id"), 40),
            "name": clean_str(section.get("name"), 60),
            "icon": clean_str(section.get("icon"), 20),
            "description": clean_str(section.get("description"), 240),
            "tier": section.get("tier") if section.get("tier") in TIERS else "free",
            "perm": "admin" if section.get("perm") == "admin" else "manage",
            "settings": [],
        }
        if section.get("beta") in ("email", "support", "builder"):
            sec["beta"] = section["beta"]
        for setting in (section.get("settings") or [])[:60]:
            if not isinstance(setting, dict) or setting.get("type") not in TYPES:
                continue
            key = clean_str(setting.get("key"), 80)
            if not key or key in seen:
                continue
            seen.add(key)
            spec = {
                "key": key,
                "label": clean_str(setting.get("label"), 80),
                "type": setting["type"],
                "description": clean_str(setting.get("description"), 300),
                "default": setting.get("default"),
                "tier": setting.get("tier") if setting.get("tier") in TIERS else sec["tier"],
                "perm": ("admin" if setting.get("perm") == "admin" else "manage") if setting.get("perm") else sec["perm"],
            }
            if setting.get("group"):
                spec["group"] = clean_str(setting["group"], 60)
            if setting.get("kind") in ("command", "event"):
                spec["kind"] = setting["kind"]
            for flag in ("multiline", "blank_default", "blank_ok", "blank_clears", "upload"):
                if setting.get(flag):
                    spec[flag] = True
            for num in ("min", "max", "maxlen", "maxitems"):
                if isinstance(setting.get(num), int) and not isinstance(setting.get(num), bool):
                    spec[num] = setting[num]
            if isinstance(setting.get("kinds"), list):
                spec["kinds"] = [k for k in setting["kinds"] if k in ("text", "announcement", "category", "voice")]
            if setting["type"] == "select":
                options = []
                for option in (setting.get("options") or [])[:25]:
                    if isinstance(option, dict) and isinstance(option.get("value"), (str, int)) and not isinstance(option.get("value"), bool):
                        options.append({"value": option["value"], "label": clean_str(str(option.get("label", option["value"])), 60)})
                if not options:
                    continue
                spec["options"] = options
            sec["settings"].append(spec)
        if sec["id"] and sec["settings"]:
            out["sections"].append(sec)
    return out


def index_schema(schema):
    index = {}
    for section in (schema or {}).get("sections", []):
        for setting in section.get("settings", []):
            index[setting["key"]] = setting
    return index


def validate_value(spec, raw, guild):
    """Return the cleaned value, or raise ValueError(message). The bot validates again."""
    kind, label = spec["type"], spec["label"]

    if kind == "toggle":
        if not isinstance(raw, bool):
            raise ValueError(f"{label} must be on or off.")
        return raw

    if kind == "number":
        if isinstance(raw, bool) or not isinstance(raw, (int, float)) or int(raw) != raw:
            raise ValueError(f"{label} must be a whole number.")
        n = int(raw)
        low, high = spec.get("min", 0), spec.get("max", 10**9)
        if n < low or n > high:
            raise ValueError(f"{label} must be between {low} and {high}.")
        return n

    if kind == "select":
        for option in spec.get("options", []):
            if raw == option["value"] and type(raw) is type(option["value"]):
                return option["value"]
        raise ValueError(f"{label} has an invalid choice.")

    if kind in ("text", "url"):
        if not isinstance(raw, str):
            raise ValueError(f"{label} must be text.")
        text = CONTROL.sub("", raw).strip()
        limit = int(spec.get("maxlen", 200))
        if len(text) > limit:
            raise ValueError(f"{label} must be {limit} characters or fewer.")
        if not text:
            if spec.get("blank_default"):
                return spec.get("default", "")
            if spec.get("blank_ok") or spec.get("blank_clears"):
                return ""
            raise ValueError(f"{label} cannot be empty.")
        if kind == "url" and (not text.startswith(("https://", "http://")) or " " in text):
            raise ValueError(f"{label} must be a direct http(s) link.")
        return text

    if kind == "tags":
        limit_items = int(spec.get("maxitems", 50))
        if not isinstance(raw, list) or len(raw) > limit_items:
            raise ValueError(f"{label} must be a list of up to {limit_items} items.")
        out, seen = [], set()
        for item in raw:
            if not isinstance(item, str):
                raise ValueError(f"{label} must contain only text.")
            value = CONTROL.sub("", item).strip()
            if not spec.get("keepcase"):
                value = value.lower()
            if not value:
                continue
            if len(value) > int(spec.get("maxlen", 100)):
                raise ValueError(f"{label}: an entry is too long.")
            if value not in seen:
                seen.add(value)
                out.append(value)
        return out

    if kind == "channels":
        ids = {c["id"] for c in guild.get("channels", []) if c.get("type") in ("text", "announcement")}
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 25)) or any(not isinstance(x, str) or x not in ids for x in raw):
            raise ValueError(f"{label}: pick existing text channels (up to {spec.get('maxitems', 25)}).")
        return list(dict.fromkeys(raw))

    if kind == "creators":
        import creators
        return creators.clean_creators(raw, guild, label, spec, lambda: secrets.token_hex(4))

    if kind == "levelroles":
        ids = {r["id"] for r in guild.get("roles", [])}
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 25)):
            raise ValueError(f"{label} can have at most {spec.get('maxitems', 25)} rewards.")
        out, seen = [], set()
        for item in raw:
            lvl = item.get("level") if isinstance(item, dict) else None
            if isinstance(lvl, bool) or not isinstance(lvl, int) or not 1 <= lvl <= 1000 or lvl in seen or item.get("role") not in ids:
                raise ValueError(f"{label}: each reward needs a unique level (1-1000) and a role.")
            seen.add(lvl)
            out.append({"level": lvl, "role": item["role"]})
        return sorted(out, key=lambda x: x["level"])

    if kind == "airules":
        import airules_core
        if raw in (None, ""):
            return []
        if not isinstance(raw, list) or len(json.dumps(raw, separators=(",", ":"))) > 400000:
            raise ValueError(f"{label} is too large or invalid.")
        return airules_core.clean_rules(raw, strict=True)

    if kind == "card":
        if raw in (None, "", {}):
            return {}
        if not isinstance(raw, dict) or len(json.dumps(raw, separators=(",", ":"))) > 60000:
            raise ValueError(f"{label} is too large or invalid.")
        return raw

    if kind == "builder":
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 50)):
            raise ValueError(f"{label}: too many entries.")
        if len(json.dumps(raw, separators=(",", ":"))) > 100000:
            raise ValueError(f"{label} is too large.")
        return raw

    if kind == "roles":
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 20)):
            raise ValueError(f"{label} can have at most {spec.get('maxitems', 20)} roles.")
        ids = {r["id"] for r in guild.get("roles", [])}
        out = []
        for item in raw:
            if not isinstance(item, str) or not SNOWFLAKE.match(item) or item not in ids:
                raise ValueError(f"{label}: a chosen role was not found.")
            if item not in out:
                out.append(item)
        return out

    if kind == "tickettypes":
        if not isinstance(raw, list) or len(raw) > 5:
            raise ValueError(f"{label} can have at most 5 types.")
        out, seen = [], set()
        for item in raw:
            if not isinstance(item, dict):
                raise ValueError(f"{label}: invalid entry.")
            name = clean_str(item.get("label"), 45)
            if not name:
                raise ValueError(f"{label}: every button needs a name.")
            if name.lower() in seen:
                raise ValueError(f"{label}: two buttons are called '{name}'.")
            seen.add(name.lower())
            action = item.get("action") if item.get("action") in ("form", "channel", "dm", "link", "apply", "apply_dm", "apply_web") else "form"
            qs = [clean_str(q, 45) for q in (item.get("questions") or []) if isinstance(q, str)]
            mo = item.get("max_open", 1)
            extra = {"id": clean_str(item.get("id"), 12)}
            if action == "apply":
                extra["form_id"] = clean_str(item.get("form_id"), 12)
            if action in ("apply_dm", "apply_web") and isinstance(item.get("apply"), dict) and len(json.dumps(item["apply"], separators=(",", ":"))) <= 30000:
                extra["apply"] = item["apply"]
            out.append({**extra, "label": name, "emoji": clean_str(item.get("emoji"), 8), "action": action,
                        "url": clean_str(item.get("url"), 300), "category_id": clean_str(item.get("category_id"), 25),
                        "staff_role_id": clean_str(item.get("staff_role_id"), 25), "welcome": clean_str(item.get("welcome"), 500),
                        "max_open": mo if isinstance(mo, int) and not isinstance(mo, bool) and 1 <= mo <= 5 else 1,
                        "questions": [q for q in qs if q][:5]})
        return out

    if kind == "appealcfg":
        c = raw if isinstance(raw, dict) else {}
        chan_ids = {x["id"] for x in guild.get("channels", [])}
        role_ids = {r["id"] for r in guild.get("roles", [])}
        pick = lambda v, ids: v if isinstance(v, str) and v in ids else ""
        num = lambda v, lo, hi, d: v if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi else d
        ty = c.get("types") if isinstance(c.get("types"), dict) else {}
        ou = c.get("outside") if isinstance(c.get("outside"), dict) else {}
        where = c.get("where") if c.get("where") in ("channel", "thread", "message") else "channel"
        return {"enabled": bool(c.get("enabled", True)), "types": {k: bool(ty.get(k)) for k in ("ban", "timeout", "kick", "warn")}, "where": where,
                "channel_id": pick(c.get("channel_id"), chan_ids), "category_id": pick(c.get("category_id"), chan_ids),
                "name_tpl": clean_str(c.get("name_tpl"), 100) or "appeal-{username}", "staff_role_id": pick(c.get("staff_role_id"), role_ids),
                "limit": num(c.get("limit"), 0, 20, 3), "cooldown_hours": num(c.get("cooldown_hours"), 0, 720, 24),
                "outside": {k: bool(ou.get(k, True)) for k in ("on", "ban", "kick", "timeout", "dm")}}
    if kind == "tpanels":
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 24)):
            raise ValueError(f"{label}: too many panels or invalid data.")
        chan_ids = {c["id"] for c in guild.get("channels", [])}
        role_ids = {r["id"] for r in guild.get("roles", [])}
        pick = lambda v, ids: v if isinstance(v, str) and v in ids else ""
        flag = lambda v: bool(v) if isinstance(v, (bool, int)) else False
        small = lambda v, lo, hi, d: v if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi else d
        kinds = ("channel", "thread", "apply_dm", "apply_web", "modmail")
        out, seen_names = [], set()
        for p in raw:
            if not isinstance(p, dict):
                raise ValueError(f"{label}: invalid panel.")
            name = clean_str(p.get("name"), 45)
            if not name:
                raise ValueError(f"{label}: every panel needs a name.")
            if name.lower() in seen_names:
                raise ValueError(f"{label}: two panels are called '{name}'.")
            seen_names.add(name.lower())
            kind = p.get("kind") if p.get("kind") in kinds else "channel"
            style = "menu" if p.get("style") == "menu" else "buttons"
            btns, seen = [], set()
            for b in (p.get("buttons") or [])[: (25 if style == "menu" else 5)]:
                if not isinstance(b, dict):
                    continue
                bl = clean_str(b.get("label"), 45)
                if not bl:
                    raise ValueError(f"{label}: every button needs a name.")
                if bl.lower() in seen:
                    raise ValueError(f"{label}: two buttons are called '{bl}'.")
                seen.add(bl.lower())
                qs = []
                apply_kind = kind in ("apply_dm", "apply_web")
                for q in (b.get("questions") or [])[: (25 if apply_kind else 5)]:
                    if not isinstance(q, dict):
                        continue
                    qt = clean_str(q.get("q"), 300)
                    if not qt:
                        continue
                    allowed = ("short", "long", "choice") if apply_kind else ("short", "long", "choice", "radio", "multi", "yesno", "user", "role", "channel", "mention", "file")
                    k = q.get("kind") if q.get("kind") in allowed else "short"
                    cap_o = 25 if k == "choice" else 10
                    opts = [clean_str(o, 80) for o in (q.get("options") or [])[:cap_o] if isinstance(o, str)]
                    opts = [o for o in opts if o]
                    if k in ("choice", "radio", "multi") and len(opts) < 2:
                        raise ValueError(f"{label}: the question '{qt[:30]}' needs at least 2 options.")
                    qs.append({"q": qt, "kind": k, "required": flag(q.get("required", True)), "options": opts if k in ("choice", "radio", "multi") else []})
                form = flag(b.get("form")) or kind in ("apply_dm", "apply_web")
                if kind in ("apply_dm", "apply_web") and not qs:
                    raise ValueError(f"{label}: add at least one question to '{bl}'.")
                btns.append({"id": clean_str(b.get("id"), 12), "label": bl, "emoji": clean_str(b.get("emoji"), 8),
                             "color": b.get("color") if b.get("color") in ("primary", "success", "danger", "secondary") else "primary",
                             "form": form and bool(qs), "questions": qs, "what": clean_str(b.get("what"), 100), "legacy": (b.get("legacy") if isinstance(b.get("legacy"), dict) and len(json.dumps(b.get("legacy"))) <= 20000 else None),
                             "welcome": clean_str(b.get("welcome"), 1000), "name_tpl": clean_str(b.get("name_tpl"), 100), "desc_tpl": clean_str(b.get("desc_tpl"), 300),
                             "category_id": pick(b.get("category_id"), chan_ids), "staff_role_id": pick(b.get("staff_role_id"), role_ids),
                             "ping_role_id": pick(b.get("ping_role_id"), role_ids), "max_open": small(b.get("max_open"), 1, 5, 1)})
            if not btns:
                raise ValueError(f"{label}: '{name}' needs at least one button.")
            ex = p.get("extras") if isinstance(p.get("extras"), dict) else {}
            ap = p.get("apply") if isinstance(p.get("apply"), dict) else {}
            color = clean_str(p.get("color"), 7)
            out.append({"id": clean_str(p.get("id"), 12), "name": name, "kind": kind, "style": style, "channel_id": pick(p.get("channel_id"), chan_ids),
                        "title": clean_str(p.get("title"), 100), "description": clean_str(p.get("description"), 1000),
                        "color": color if re.match(r"^#[0-9a-fA-F]{6}$", color or "") else "", "banner": clean_str(p.get("banner"), 300),
                        "welcome": clean_str(p.get("welcome"), 1000), "name_tpl": clean_str(p.get("name_tpl"), 100) or "{type}-ticket-{username}",
                        "desc_tpl": clean_str(p.get("desc_tpl"), 300), "category_id": pick(p.get("category_id"), chan_ids),
                        "staff_role_id": pick(p.get("staff_role_id"), role_ids), "ping_role_id": pick(p.get("ping_role_id"), role_ids),
                        "buttons": btns,
                        "extras": {"dm_owner": flag(ex.get("dm_owner")), "rating": flag(ex.get("rating", True)), "close_reason": flag(ex.get("close_reason", True)),
                                   "transcript": flag(ex.get("transcript")), "reopen": flag(ex.get("reopen")), "autoclose_hours": small(ex.get("autoclose_hours"), 0, 720, 0),
                                   "warn_hours": small(ex.get("warn_hours"), 0, 720, 0)},
                        "apply": {"max_per_person": small(ap.get("max_per_person"), 1, 10, 1), "cooldown_hours": small(ap.get("cooldown_hours"), 0, 720, 24),
                                  "accept_role": pick(ap.get("accept_role"), role_ids),
                                  "accept_message": clean_str(ap.get("accept_message"), 1000), "deny_message": clean_str(ap.get("deny_message"), 1000)}})
        if len(json.dumps(out, separators=(",", ":"))) > 200000:
            raise ValueError(f"{label} is too large.")
        return out

    if kind == "applyforms":
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 25)) or any(not isinstance(p, dict) for p in raw):
            raise ValueError(f"{label}: too many forms or invalid data.")
        if len(json.dumps(raw, separators=(",", ":"))) > 200000:
            raise ValueError(f"{label} is too large.")
        return raw  # the bot checks every field

    if kind == "ticketpanels":
        if not isinstance(raw, list) or len(raw) > int(spec.get("maxitems", 24)) or any(not isinstance(p, dict) for p in raw):
            raise ValueError(f"{label}: too many panels or invalid data.")
        if len(json.dumps(raw, separators=(",", ":"))) > 200000:
            raise ValueError(f"{label} is too large.")
        return raw  # the bot checks every field against your plan

    if kind in ("channel", "role", "user"):
        if raw == "" or raw is None:
            return ""
        if not isinstance(raw, str) or not SNOWFLAKE.match(raw):
            raise ValueError(f"{label} is not a valid selection.")
        if kind == "channel":
            kinds = spec.get("kinds") or list(TEXT_KINDS)
            match = [c for c in guild.get("channels", []) if c["id"] == raw]
            if not match or match[0]["type"] not in kinds:
                raise ValueError(f"{label}: that channel was not found (or is the wrong type).")
        elif kind == "role":
            match = [r for r in guild.get("roles", []) if r["id"] == raw and not r.get("managed")]
            if not match:
                raise ValueError(f"{label}: that role was not found.")
        return raw

    raise ValueError(f"{label} has an unknown type.")


def tier_active(guild, tier):
    if tier == "free":
        return True
    return bool(((guild.get("tiers") or {}).get(tier) or {}).get("active"))
