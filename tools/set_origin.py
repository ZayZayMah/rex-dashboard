"""Final switch to a new address: rewrites the address baked into the static pages (canonical/Open Graph tags, JSON-LD, sitemap, robots).
Usage: python3 tools/set_origin.py https://rex.disapp.workers.dev   (run once, then commit and push)
Until you run this, both addresses already WORK; this only changes what search engines and link previews see."""
import os, re, sys
new = (sys.argv[1] if len(sys.argv) > 1 else "").rstrip("/")
if not re.fullmatch(r"https://[A-Za-z0-9.-]+", new):
    sys.exit("Give the new address, e.g. https://rex.disapp.workers.dev")
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
old = re.compile(r"https://rex\.[a-z0-9]+\.workers\.dev")
n = 0
for d, _, files in os.walk(os.path.join(root, "public")):
    for f in files:
        if f.endswith((".html", ".xml", ".txt", ".json", ".js")):
            p = os.path.join(d, f)
            t = open(p, encoding="utf-8").read()
            t2 = old.sub(new, t)
            if t2 != t:
                open(p, "w", encoding="utf-8").write(t2); n += 1
for f in ("tools/seo.py", "tools/build_pages.py", "README.md", "src/worker.py"):
    p = os.path.join(root, f)
    t = open(p, encoding="utf-8").read()
    t2 = old.sub(new, t)
    if t2 != t:
        open(p, "w", encoding="utf-8").write(t2); n += 1
print("updated", n, "files")
