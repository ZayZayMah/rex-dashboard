"""Emails a Rex document (Terms, Privacy, Rules, Security) to the person who asked for it in Discord with /docs.
Goes only to the address on that person's own Rex account, in the same themed look as the other Rex emails."""
import html as _h
import re
from agent import _mask
from verify import PALS, pick_theme

ALLOWED = {"terms", "privacy", "rules", "security"}


def _inline(t, p):
    t = _h.escape(t)
    t = re.sub(r"\*\*([^*]+)\*\*", r"<b style='color:" + p["title"] + "'>\\1</b>", t)
    t = re.sub(r"`([^`]+)`", r"<code style='background:" + p["bg"] + ";padding:1px 5px;border-radius:4px;font-size:90%'>\\1</code>", t)

    def link(m):
        u = m.group(2)
        u = u
        return "<a href='" + u + "' style='color:" + p["accent"] + "'>" + m.group(1) + "</a>"
    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", link, t)


def body_html(md, p, origin):
    md = md.replace("(/docs/", "(" + origin + "/docs/").replace("(/support", "(" + origin + "/support").replace("(support:)", "(" + origin + "/support)")
    lines, i, out = md.split("\n"), 0, []
    tx = "font-size:15px;line-height:1.65;color:" + p["text"] + ";margin:0 0 14px"
    while i < len(lines):
        ln = lines[i]
        if not ln.strip():
            i += 1
        elif ln.startswith("## ") or ln.startswith("### "):
            lvl = 3 if ln.startswith("### ") else 2
            out.append("<h%d style='margin:26px 0 10px;font-size:%dpx;color:%s'>%s</h%d>" % (lvl, 19 if lvl == 2 else 16, p["accent"] if lvl == 2 else p["title"], _inline(ln[lvl + 1:], p), lvl)); i += 1
        elif ln.startswith("> "):
            q = []
            while i < len(lines) and lines[i].startswith("> "):
                q.append(lines[i][2:]); i += 1
            out.append("<div style='background:" + p["bg"] + ";border-left:3px solid " + p["accent"] + ";border-radius:8px;padding:12px 14px;" + tx + "'>" + _inline(" ".join(q), p) + "</div>")
        elif ln.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")]); i += 1
            t = ["<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='border-collapse:collapse;margin:0 0 16px'>"]
            for n, r in enumerate([r for k, r in enumerate(rows) if k != 1]):
                tag, bg = ("th", p["head"]) if n == 0 else ("td", p["bg"] if n % 2 else p["card"])
                t.append("<tr>" + "".join("<%s align='left' valign='top' style='padding:8px 10px;font-size:13px;line-height:1.5;color:%s;background:%s;border:1px solid %s'>%s</%s>" % (tag, p["title"] if n == 0 else p["text"], bg, p["line"], _inline(c, p), tag) for c in r) + "</tr>")
            out.append("".join(t) + "</table>")
        elif re.match(r"^(- |\d+\. )", ln):
            ordered = not ln.startswith("- ")
            items = []
            while i < len(lines) and re.match(r"^(- |\d+\. )", lines[i]):
                items.append("<li style='margin:0 0 6px'>" + _inline(re.sub(r"^(- |\d+\. )", "", lines[i]), p) + "</li>"); i += 1
            tg = "ol" if ordered else "ul"
            out.append("<%s style='%s;padding-left:22px'>%s</%s>" % (tg, tx, "".join(items), tg))
        else:
            para = []
            while i < len(lines) and lines[i].strip() and not re.match(r"^(#{2,3} |> |\||- |\d+\. )", lines[i]):
                para.append(lines[i]); i += 1
            out.append("<p style='" + tx + "'>" + _inline(" ".join(para), p) + "</p>")
    return "".join(out)


def build(title, updated, md, theme, origin, slug):
    p = PALS.get(theme) or PALS["normal"]
    body = md.split("\n---\n", 1)[-1]
    logo = (origin + "/img/rex-logo.png") if origin else ""
    head = ("<img src='" + logo + "' width='44' height='44' alt='Rex' style='display:block;border:0;border-radius:12px;margin:0 auto 12px'>") if logo else ""
    return (
        "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='color-scheme' content='dark'></head>"
        "<body style='margin:0;padding:0;background:" + p["bg"] + "'><table role='presentation' width='100%' cellpadding='0' cellspacing='0' bgcolor='" + p["bg"] + "'><tr><td align='center' style='padding:28px 12px'>"
        "<table role='presentation' width='640' cellpadding='0' cellspacing='0' bgcolor='" + p["card"] + "' style='width:640px;max-width:100%;background:" + p["card"] + ";border:1px solid " + p["line"] + ";border-radius:16px;font-family:" + p["font"] + "'>"
        "<tr><td align='center' bgcolor='" + p["head"] + "' style='background:" + p["head"] + ";padding:26px 24px 20px;border-bottom:3px solid " + p["accent"] + ";border-radius:16px 16px 0 0'>" + head +
        "<div style='font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:" + p["accent"] + ";font-weight:700'>" + p["deco"] + "Rex documents</div>"
        "<h1 style='margin:8px 0 4px;font-size:26px;line-height:1.25;color:" + p["title"] + "'>" + _h.escape(title) + "</h1>"
        "<div style='font-size:13px;color:" + p["muted"] + "'>Last updated " + _h.escape(updated) + "</div></td></tr>"
        "<tr><td style='padding:22px 28px 6px'>" + body_html(body, p, origin) + "</td></tr>"
        "<tr><td style='padding:6px 28px 26px'><p style='margin:0;font-size:12px;line-height:1.6;color:" + p["muted"] + "'>You asked for this with /docs in Discord. "
        "Rex is an independent Discord bot, not an official Discord product. "
        "<a href='" + origin + "/docs/" + slug + "' style='color:" + p["accent"] + "'>Read the current version online</a>.</p></td></tr>"
        "</table></td></tr></table></body></html>")


def plain(title, updated, md, origin, slug):
    body = md.split("\n---\n", 1)[-1]
    body = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r"\1", body)
    body = re.sub(r"\*\*|`", "", body)
    return title.upper() + "\nLast updated " + updated + "\n\n" + body + "\n\nRead the current version: " + origin + "/docs/" + slug + "\nRex is an independent Discord bot."


async def send(w, raw):
    import features
    uid = str(raw.get("user") or "")
    slug = str(raw.get("slug") or "")
    if not uid.isdigit() or slug not in ALLOWED:
        return {"ok": False, "message": "That document can't be emailed."}
    if await w.store.get("dm:" + uid):
        return {"ok": False, "message": "You just asked for an email. Please wait a minute."}
    rec = await w.get_user(uid) or {}
    addr = rec.get("e") or ""
    if not addr:
        return {"ok": False, "message": "I don't have your email. Log in to the Rex website once (and allow email), then try again."}
    g = await features._gmail(w)
    if not g:
        return {"ok": False, "message": "Email sending isn't connected right now."}
    try:
        origin = w.site_origins()[0] or ""
    except Exception:
        origin = ""
    title, updated, md = str(raw.get("title") or slug.title())[:80], str(raw.get("updated") or "")[:40], str(raw.get("md") or "")[:60000]
    if len(md) < 50:
        return {"ok": False, "message": "I couldn't load that document."}
    html = build(title, updated, md, await pick_theme(w, {}), origin, slug)
    await w.store.put("dm:" + uid, 1, ttl=60)
    st, _ = await features._gmail_send(w, g, features.build_mime(g["addr"], addr, "Rex: " + title, html, plain(title, updated, md, origin, slug), "mailto:" + g["addr"]))
    return {"ok": st == 200, "masked": _mask(addr), "message": None if st == 200 else "The email couldn't be sent."}
