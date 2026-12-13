"""Run:  python3 tools/seo.py
Writes search-engine tags into every public page (title, description, canonical, robots, Open Graph, JSON-LD and a block of plain text
that crawlers can read before the scripts run), then regenerates public/robots.txt and public/sitemap.xml.
Safe to run again: it replaces what it wrote last time.
Set SITE to your own domain once you have one (for example https://rexbot.gg) and run it again."""
import html, json, os, re, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
SITE = os.environ.get("REX_SITE", "https://rex.g7m4fcmnz9.workers.dev").rstrip("/")
KEYWORDS = "Rex, Rex bot, Discord bot, all-in-one Discord bot, Discord moderation bot, Discord ticket bot, Discord leveling bot, Discord economy bot, Discord AI bot, AutoMod, Discord dashboard, custom commands, giveaways"
TODAY = datetime.date.today().isoformat()

# file -> (path, title, description, indexable, heading, text, sitemap priority, changefreq)
PAGES = {
 "index.html": ("/", "Rex: the all-in-one Discord bot for moderation, tickets, levels and AI",
   "Rex is an all-in-one Discord bot with moderation, AutoMod, tickets, levels, economy, giveaways, custom commands and AI, plus a web dashboard to set it all up. Add it free.", True,
   "Rex: the all-in-one Discord bot",
   "Rex is an all-in-one Discord bot for moderation, AutoMod, support tickets, levels and XP, economy and games, giveaways, polls, verification, anti-raid security and a built-in AI assistant. Manage everything from a web dashboard, build your own commands with blocks, and add Rex to your server for free.", 1.0, "weekly"),
 "about.html": ("/about", "About Rex: features of the all-in-one Discord bot",
   "What the Rex Discord bot does: moderation, tickets, levels, security, AI and a full web dashboard. How to add Rex and where to find commands and premium plans.", True,
   "About the Rex Discord bot", "Rex is a Discord bot that handles moderation, tickets, levels, economy, giveaways, security and AI for your community. This page explains what it does, how to add it to your server and where to find the command list, Premium plans and live stats.", 0.8, "monthly"),
 "commands.html": ("/commands", "Rex commands: every Discord slash command with usage and options",
   "Browse every Rex Discord bot slash command: moderation, tickets, levels, economy, games, fun and utility, with options and who can use each one.", True,
   "Rex Discord bot commands", "Every Rex slash command with what it does, its options and who can run it. Search by name or filter by category: moderation, tickets, levels, economy, games, security and utility.", 0.9, "weekly"),
 "premium.html": ("/premium", "Rex Premium, Priority and Ultra: Discord bot plans",
   "Compare Rex Premium, Priority and Ultra: AutoMod, multiple tickets, custom commands, anti-raid, your own bot name and picture, and more for your Discord server.", True,
   "Rex Premium, Priority and Ultra", "Rex is free to use. Premium adds AutoMod, several ticket types and the custom command builder. Priority adds faster support, Anti Raid and Anti Betray. Ultra adds AI automod, security monitoring and your own bot name, picture and banner.", 0.8, "monthly"),
 "updates.html": ("/updates", "Rex updates and changelog: new Discord bot features",
   "The Rex changelog: new features, bug fixes and improvements to the Discord bot and its web dashboard, newest first.", True,
   "Rex updates and bug fixes", "New features and fixes for the Rex Discord bot and its dashboard, listed newest first, with links to read more.", 0.7, "weekly"),
 "live.html": ("/live", "Rex live status: Discord bot uptime, servers and latency",
   "See whether the Rex Discord bot is online right now: uptime, latency, servers and members, updated live.", True,
   "Rex live status", "Live uptime, latency, server count and member count for the Rex Discord bot.", 0.5, "daily"),
 "welcome.html": ("/welcome", "Welcome to Rex: getting started guide for the Discord bot",
   "Step-by-step guide to set up Rex on your Discord server: add the bot, open the dashboard, set up tickets, welcome messages, levels and protection.", True,
   "Getting started with Rex", "A short guide to adding Rex to your Discord server and setting up tickets, welcome messages, levels, moderation and protection from the dashboard.", 0.7, "monthly"),
 "ai.html": ("/ai", "Ask Rex AI: free Discord bot assistant on the web",
   "Chat with Rex AI for free: ask questions, share pictures and paste links. The same AI that answers when you mention Rex in Discord.", True,
   "Ask Rex AI", "Chat with the Rex AI assistant on the web. Ask questions, share pictures and paste links, just like mentioning Rex in Discord.", 0.6, "monthly"),
 "dashboard.html": ("/dashboard", "Rex Dashboard: manage your Discord bot settings online",
   "Log in with Discord and manage Rex for your server: moderation, tickets, levels, AutoMod, welcome messages, custom commands and security from one dashboard.", True,
   "The Rex dashboard", "Log in with Discord, pick a server you manage and change every Rex setting from your browser: moderation, AutoMod, tickets, levels, economy, welcome messages, logs, security and custom commands. Every change is checked against your Discord permissions and logged.", 0.9, "weekly"),
 "support.html": ("/support", "Rex Support: help, tickets and bug reports for the Discord bot",
   "Get help with the Rex Discord bot: chat with the support helper, open a ticket or report a bug. Works even if you are not in the support server.", True,
   "Rex support", "Need help with Rex? Chat with the support helper, open a support ticket or report a bug. You do not have to be in the support server, so it also works if you were banned or locked out.", 0.9, "weekly"),
 "docs-view.html": ("/docs", "Rex documentation: guides for the Discord bot",
   "Read the Rex guides: getting started, commands and settings, plans, moderation, security, troubleshooting, FAQ, terms and privacy.", True,
   "Rex documentation", "Guides for the Rex Discord bot: getting started, commands and settings, plans and billing, moderation, security, troubleshooting, FAQ, terms and privacy.", 0.7, "monthly"),
}
NOINDEX = ["404.html", "advent.html", "admin.html", "apply.html", "command.html", "developer.html", "game.html", "email-builder.html", "email-prefs.html", "incident.html", "owner.html", "page-builder.html", "page.html", "profile.html", "server.html", "studio.html", "transcript.html"]

BEGIN, END = "<!-- seo:begin -->", "<!-- seo:end -->"
def e(s): return html.escape(s, quote=True)

def ld(path, title, desc, name):
    org = {"@type": "Organization", "@id": SITE + "/#org", "name": "Rex", "url": SITE + "/", "logo": SITE + "/img/rex-logo.png"}
    if path == "/":
        data = [
            {"@context": "https://schema.org", "@type": "WebSite", "@id": SITE + "/#site", "url": SITE + "/", "name": "Rex", "alternateName": ["Rex Discord Bot", "Rex bot"], "description": desc, "inLanguage": "en", "publisher": {"@id": SITE + "/#org"}},
            dict(org, **{"@context": "https://schema.org"}),
            {"@context": "https://schema.org", "@type": "SoftwareApplication", "name": "Rex", "alternateName": "Rex Discord Bot", "applicationCategory": "CommunicationApplication", "operatingSystem": "Discord", "description": desc, "url": SITE + "/", "image": SITE + "/img/og.png",
             "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "featureList": ["Moderation and AutoMod", "Support tickets", "Levels and XP", "Economy and games", "Giveaways and polls", "Anti-raid security", "AI assistant", "Web dashboard", "Custom command builder"]},
        ]
    else:
        data = [{"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Rex", "item": SITE + "/"}, {"@type": "ListItem", "position": 2, "name": name, "item": SITE + path}]},
            {"@context": "https://schema.org", "@type": "WebPage", "url": SITE + path, "name": title, "description": desc, "isPartOf": {"@id": SITE + "/#site"}, "primaryImageOfPage": SITE + "/img/og.png"}]
    return "".join('<script type="application/ld+json">' + json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + "</script>" for d in data)

def clean(s):
    s = re.sub(re.escape(BEGIN) + r".*?" + re.escape(END), "", s, flags=re.S)
    for pat in (r'<title>.*?</title>\s*', r'<meta name="description"[^>]*>\s*', r'<meta name="robots"[^>]*>\s*', r'<meta name="keywords"[^>]*>\s*', r'<link rel="canonical"[^>]*>\s*',
                r'<meta property="og:(title|description|url|image:alt|locale)"[^>]*>\s*', r'<meta name="twitter:(title|description|image:alt)"[^>]*>\s*'):
        s = re.sub(pat, "", s, flags=re.S)
    return s

def patch(fn, path, title, desc, index, heading, text):
    p = os.path.join(PUB, fn)
    s = clean(open(p, encoding="utf-8").read())
    url = SITE + path
    tags = [BEGIN, f"<title>{e(title)}</title>", f'<meta name="description" content="{e(desc)}">']
    if index:
        tags += ['<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">', f'<meta name="keywords" content="{e(KEYWORDS)}">', f'<link rel="canonical" href="{url}">']
    else:
        tags += ['<meta name="robots" content="noindex,nofollow">']
    tags += [f'<meta property="og:title" content="{e(title)}">', f'<meta property="og:description" content="{e(desc)}">', f'<meta property="og:url" content="{url}">', '<meta property="og:locale" content="en_US">',
             '<meta property="og:image:alt" content="Rex, the all-in-one Discord bot: moderation, tickets, levels, security and AI">',
             f'<meta name="twitter:title" content="{e(title)}">', f'<meta name="twitter:description" content="{e(desc)}">',
             '<meta name="twitter:image:alt" content="Rex, the all-in-one Discord bot: moderation, tickets, levels, security and AI">']
    if index:
        tags.append(ld(path, title, desc, heading))
    tags.append(END)
    block = "\n".join(tags) + "\n"
    s = s.replace("</head>", block + "</head>", 1)
    # plain text for crawlers; the page scripts replace it as soon as they run
    s = re.sub(r'<section class="seo-static">.*?</section>', "", s, flags=re.S)
    if index and '<main id="app" class="wrap">' in s:
        nav = " · ".join(f'<a href="{pp}">{e(n)}</a>' for pp, n in [("/", "Home"), ("/about", "About"), ("/commands", "Commands"), ("/premium", "Premium"), ("/dashboard", "Dashboard"), ("/support", "Support"), ("/docs", "Docs"), ("/updates", "Updates")])
        seo = f'<section class="seo-static"><h1>{e(heading)}</h1><p>{e(text)}</p><p>{nav}</p></section>'
        s = s.replace('<main id="app" class="wrap">', '<main id="app" class="wrap">' + seo, 1)
    open(p, "w", encoding="utf-8").write(s)

for fn, (path, title, desc, index, heading, text, prio, freq) in PAGES.items():
    patch(fn, path, title, desc, index, heading, text)
for fn in NOINDEX:
    p = os.path.join(PUB, fn)
    if os.path.exists(p):
        s = open(p, encoding="utf-8").read()
        s = clean(s)
        t = re.search(r"<title>.*?</title>", open(p, encoding="utf-8").read(), re.S)
        title = (t.group(0) if t else "<title>Rex</title>")
        s = s.replace("</head>", BEGIN + "\n" + title + '\n<meta name="robots" content="noindex,nofollow">\n' + END + "\n</head>", 1) if "<title>" not in s else s.replace("</head>", BEGIN + '\n<meta name="robots" content="noindex,nofollow">\n' + END + "\n</head>", 1)
        open(p, "w", encoding="utf-8").write(s)

# docs pages (one entry per guide)
docs = []
try:
    docs = json.load(open(os.path.join(PUB, "data", "docs", "index.json")))
except Exception:
    pass

imgs = {
 "/": [("/img/og.png", "Rex, the all-in-one Discord bot for moderation, tickets, levels and AI"), ("/img/rex-logo.png", "Rex Discord bot logo"), ("/img/welcome/home.png", "The Rex website home page")],
 "/dashboard": [("/img/welcome/server-groups.png", "Rex dashboard server settings groups"), ("/img/welcome/server-tickets.png", "Rex dashboard ticket settings")],
 "/premium": [("/img/welcome/premium.png", "Rex Premium, Priority and Ultra plans")],
 "/welcome": [("/img/welcome/ill-add-bot.png", "How to add Rex to a Discord server"), ("/img/welcome/ill-ticket.png", "A Rex support ticket in Discord"), ("/img/welcome/profile.png", "Your Rex profile page")],
}
urls = []
for fn, (path, title, desc, index, heading, text, prio, freq) in PAGES.items():
    if fn == "docs-view.html":
        continue
    urls.append((path, prio, freq))
urls.append(("/docs", 0.7, "monthly"))
for d in docs:
    if d.get("slug") and d["slug"] != "home":
        urls.append(("/docs/" + d["slug"], 0.6, "monthly"))
out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">']
for path, prio, freq in urls:
    out.append(f"<url><loc>{SITE}{path if path != '/' else '/'}</loc><lastmod>{TODAY}</lastmod><changefreq>{freq}</changefreq><priority>{prio}</priority>")
    for src, cap in imgs.get(path, []):
        if os.path.exists(os.path.join(PUB, src.lstrip("/"))):
            out.append(f"<image:image><image:loc>{SITE}{src}</image:loc><image:caption>{e(cap)}</image:caption></image:image>")
    out.append("</url>")
out.append("</urlset>")
open(os.path.join(PUB, "__static", "sitemap.xml"), "w", encoding="utf-8").write("\n".join(out) + "\n")
open(os.path.join(PUB, "__static", "robots.txt"), "w", encoding="utf-8").write(f"""User-agent: *
Allow: /
Allow: /img/
Disallow: /api/
Disallow: /auth/
Disallow: /owner
Disallow: /admin
Disallow: /profile
Disallow: /developer
Disallow: /game
Disallow: /server
Disallow: /studio
Disallow: /email-builder
Disallow: /page-builder
Disallow: /transcript
Disallow: /apply
Disallow: /incident

Sitemap: {SITE}/sitemap.xml
""")
print("seo done:", len(urls), "urls in the sitemap")
