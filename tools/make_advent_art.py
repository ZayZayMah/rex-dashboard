"""Draws the advent calendar pictures (original art, Pillow). Run: python3 tools/make_advent_art.py"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(__file__))
import advent_tree as T
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "img", "advent")
os.makedirs(OUT, exist_ok=True)
B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
F = lambda s: ImageFont.truetype(B, s)
TIER = {"common": ((120, 170, 200), (40, 70, 100)), "uncommon": ((110, 210, 140), (20, 90, 60)), "rare": ((90, 150, 255), (25, 50, 140)),
        "epic": ((190, 120, 255), (70, 30, 130)), "legendary": ((255, 190, 70), (150, 70, 10)), "mythic": ((255, 110, 150), (110, 20, 70))}
random.seed(7)


def grad(w, h, c1, c2):
    im = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(im)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3)))
    return im


def snow(im, n=60, seed=1):
    r = random.Random(seed)
    d = ImageDraw.Draw(im, "RGBA")
    for _ in range(n):
        x, y, s = r.randrange(im.width), r.randrange(im.height), r.randrange(2, 6)
        d.ellipse([x, y, x + s, y + s], fill=(255, 255, 255, r.randrange(90, 220)))


def star(d, cx, cy, R, fill, n=5, inner=0.45, rot=-90):
    pts = []
    for i in range(n * 2):
        r = R if i % 2 == 0 else R * inner
        a = math.radians(rot + i * 180 / n)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon(pts, fill=fill)


def tree(d, cx, cy, s, col=(30, 140, 70)):
    for i in range(3):
        y = cy - s * (0.55 - i * 0.28)
        w = s * (0.35 + i * 0.2)
        d.polygon([(cx, y - s * 0.38), (cx - w, y + s * 0.1), (cx + w, y + s * 0.1)], fill=col)
    d.rectangle([cx - s * 0.07, cy + s * 0.3, cx + s * 0.07, cy + s * 0.5], fill=(110, 70, 30))
    star(d, cx, cy - s * 0.78, s * 0.14, (255, 220, 80))


def glyph(d, kind, cx, cy, s, tier):
    lt, dk = TIER[tier]
    W, G = (255, 255, 255), (255, 215, 90)
    if kind == "snow":
        for k in range(6):
            a = math.radians(k * 60)
            x, y = cx + s * math.cos(a), cy + s * math.sin(a)
            d.line([(cx, cy), (x, y)], fill=W, width=int(s * .12))
            for sg in (-1, 1):
                a2 = a + sg * math.radians(40)
                mx, my = cx + s * .6 * math.cos(a), cy + s * .6 * math.sin(a)
                d.line([(mx, my), (mx + s * .3 * math.cos(a2), my + s * .3 * math.sin(a2))], fill=W, width=int(s * .09))
    elif kind == "candy":
        d.arc([cx - s * .5, cy - s * .9, cx + s * .5, cy - s * .0], 180, 360, fill=W, width=int(s * .28))
        d.line([(cx + s * .5, cy - s * .45), (cx + s * .5, cy + s * .8)], fill=W, width=int(s * .28))
        d.line([(cx - s * .5, cy - s * .45), (cx - s * .5, cy + s * .8)], fill=W, width=int(s * .28))
        for i in range(5):
            y = cy - s * .1 + i * s * .2
            d.line([(cx - s * .64, y), (cx - s * .36, y + s * .14)], fill=(230, 50, 70), width=int(s * .09))
    elif kind == "gift":
        d.rectangle([cx - s * .7, cy - s * .35, cx + s * .7, cy + s * .7], fill=(230, 60, 80))
        d.rectangle([cx - s * .8, cy - s * .6, cx + s * .8, cy - s * .3], fill=(250, 90, 110))
        d.rectangle([cx - s * .1, cy - s * .6, cx + s * .1, cy + s * .7], fill=G)
        d.ellipse([cx - s * .45, cy - s * 1.0, cx, cy - s * .55], outline=G, width=int(s * .1))
        d.ellipse([cx, cy - s * 1.0, cx + s * .45, cy - s * .55], outline=G, width=int(s * .1))
    elif kind == "tag":
        d.rounded_rectangle([cx - s * 1.0, cy - s * .45, cx + s * 1.0, cy + s * .45], radius=int(s * .22), fill=W)
        d.rounded_rectangle([cx - s * .9, cy - s * .35, cx + s * .9, cy + s * .35], radius=int(s * .16), fill=dk)
        star(d, cx - s * .5, cy, s * .2, G)
        d.rounded_rectangle([cx - s * .18, cy - s * .1, cx + s * .7, cy + s * .1], radius=int(s * .05), fill=W)
    elif kind == "premium":
        star(d, cx, cy, s, G, 5, .42)
        star(d, cx, cy, s * .55, (255, 245, 190), 5, .42)
    elif kind == "server":
        for i in range(3):
            y = cy - s * .8 + i * s * .6
            d.rounded_rectangle([cx - s * .85, y, cx + s * .85, y + s * .46], radius=int(s * .1), fill=W)
            d.ellipse([cx + s * .45, y + s * .12, cx + s * .65, y + s * .32], fill=(60, 200, 110))
            d.rectangle([cx - s * .65, y + s * .17, cx + s * .05, y + s * .29], fill=dk)
    elif kind == "ultra":
        d.polygon([(cx + s * .15, cy - s * 1.0), (cx - s * .6, cy + s * .1), (cx - s * .05, cy + s * .1), (cx - s * .2, cy + s * 1.0), (cx + s * .65, cy - s * .15), (cx + s * .08, cy - s * .15)], fill=G)
    elif kind == "brand":
        d.ellipse([cx - s * .85, cy - s * .85, cx + s * .85, cy + s * .85], fill=W)
        d.ellipse([cx - s * .7, cy - s * .7, cx + s * .7, cy + s * .7], fill=dk)
        d.ellipse([cx - s * .4, cy - s * .55, cx + s * .4, cy + s * .25], fill=lt)
        d.pieslice([cx - s * .65, cy - s * .1, cx + s * .65, cy + s * 1.2], 180, 360, fill=lt)
        d.polygon([(cx + s * .5, cy - s * .9), (cx + s * .55, cy - s * .55), (cx + s * .9, cy - s * .5), (cx + s * .55, cy - s * .45), (cx + s * .5, cy - s * .1), (cx + s * .45, cy - s * .45), (cx + s * .1, cy - s * .5), (cx + s * .45, cy - s * .55)], fill=G)
    elif kind == "role":
        d.rounded_rectangle([cx - s * .95, cy - s * .35, cx + s * .95, cy + s * .35], radius=int(s * .35), fill=(235, 90, 130))
        d.ellipse([cx - s * .8, cy - s * .18, cx - s * .45, cy + s * .17], fill=W)
        d.rounded_rectangle([cx - s * .3, cy - s * .08, cx + s * .65, cy + s * .08], radius=int(s * .04), fill=W)
    elif kind == "crown":
        d.polygon([(cx - s, cy + s * .5), (cx - s * .9, cy - s * .6), (cx - s * .4, cy), (cx, cy - s * .8), (cx + s * .4, cy), (cx + s * .9, cy - s * .6), (cx + s, cy + s * .5)], fill=G)
        for x in (-.55, 0, .55):
            d.ellipse([cx + s * x - s * .1, cy + s * .15, cx + s * x + s * .1, cy + s * .35], fill=(230, 60, 80))
    elif kind == "reindeer":
        d.ellipse([cx - s * .5, cy - s * .35, cx + s * .5, cy + s * .75], fill=(150, 96, 52))
        for sg in (-1, 1):
            d.line([(cx + sg * s * .3, cy - s * .3), (cx + sg * s * .55, cy - s * .8), (cx + sg * s * .95, cy - s * 1.0)], fill=(120, 76, 40), width=int(s * .1))
            d.line([(cx + sg * s * .55, cy - s * .8), (cx + sg * s * .8, cy - s * .55)], fill=(120, 76, 40), width=int(s * .08))
            d.ellipse([cx + sg * s * .22 - s * .07, cy + s * .05, cx + sg * s * .22 + s * .07, cy + s * .19], fill=(30, 20, 10))
        d.ellipse([cx - s * .16, cy + s * .35, cx + s * .16, cy + s * .67], fill=(230, 50, 70))
    elif kind == "snowman":
        d.ellipse([cx - s * .6, cy + s * .1, cx + s * .6, cy + s * 1.0], fill=W)
        d.ellipse([cx - s * .42, cy - s * .55, cx + s * .42, cy + s * .25], fill=W)
        d.rectangle([cx - s * .35, cy - s * .85, cx + s * .35, cy - s * .55], fill=(40, 40, 50))
        d.rectangle([cx - s * .5, cy - s * .6, cx + s * .5, cy - s * .5], fill=(40, 40, 50))
        d.polygon([(cx, cy - s * .2), (cx + s * .45, cy - s * .12), (cx, cy - s * .05)], fill=(255, 140, 40))
        for sg in (-1, 1):
            d.ellipse([cx + sg * s * .17 - 4, cy - s * .36 - 4, cx + sg * s * .17 + 4, cy - s * .36 + 4], fill=(30, 30, 40))
    elif kind == "cocoa":
        d.rounded_rectangle([cx - s * .6, cy - s * .35, cx + s * .5, cy + s * .7], radius=int(s * .2), fill=W)
        d.arc([cx + s * .3, cy - s * .15, cx + s * .85, cy + s * .45], 270, 90, fill=W, width=int(s * .12))
        d.ellipse([cx - s * .55, cy - s * .4, cx + s * .45, cy - s * .15], fill=(110, 62, 34))
        for i in range(3):
            d.arc([cx - s * .4 + i * s * .3, cy - s * 1.0, cx - s * .2 + i * s * .3, cy - s * .5], 90, 270, fill=(255, 255, 255, 160), width=int(s * .07))
    elif kind == "letter":
        d.rounded_rectangle([cx - s * .9, cy - s * .55, cx + s * .9, cy + s * .6], radius=int(s * .1), fill=(250, 244, 228))
        d.polygon([(cx - s * .9, cy - s * .55), (cx, cy + s * .15), (cx + s * .9, cy - s * .55)], fill=(232, 222, 196))
        d.ellipse([cx - s * .17, cy - s * .05, cx + s * .17, cy + s * .29], fill=(200, 36, 56))
    elif kind == "lifetime":
        star(d, cx, cy, s * 1.05, G, 8, .5)
        d.text((cx, cy - s * .02), "∞", font=F(int(s * 1.3)), fill=(150, 40, 70), anchor="mm")


KIND = {"sticker_snow": "snow", "sticker_candy": "candy", "sticker_gift": "gift", "tag_snowflake": "tag", "tag_elf": "tag", "tag_star": "tag", "tag_santa": "tag", "tag_legend": "crown",
        "tag_gift": "gift", "lifetime_ultra": "lifetime", "sticker_reindeer": "reindeer", "sticker_snowman": "snowman", "sticker_cocoa": "cocoa", "letter_santa": "letter", "tag_reindeer": "reindeer", "tag_snowman": "snowman"}
PRIZES = [("sticker_reindeer", "common", "REINDEER STICKER"), ("sticker_snowman", "common", "SNOWMAN STICKER"), ("sticker_cocoa", "common", "HOT COCOA STICKER"), ("letter_santa", "common", "LETTER FROM SANTA"), ("tag_reindeer", "uncommon", "REINDEER TAG"), ("tag_snowman", "rare", "SNOWMAN KING TAG"), ("role_7", "uncommon", "FESTIVE ROLE 7D"), ("sticker_snow", "common", "SNOWFLAKE STICKER"), ("sticker_candy", "common", "CANDY CANE STICKER"), ("sticker_gift", "common", "GIFT STICKER"), ("tag_snowflake", "common", "SNOWFLAKE TAG"),
          ("acct_premium_1", "common", "ACCOUNT PREMIUM 1D"), ("tag_elf", "uncommon", "ELF TAG"), ("acct_premium_2", "uncommon", "ACCOUNT PREMIUM 2D"), ("branding_3", "uncommon", "BRANDING 3D"),
          ("srv_premium_1", "uncommon", "SERVER PREMIUM 1D"), ("role_7", "uncommon", "CUSTOM ROLE 7D"), ("tag_star", "rare", "GOLDEN STAR TAG"), ("acct_premium_7", "rare", "ACCOUNT PREMIUM 7D"),
          ("srv_premium_7", "rare", "SERVER PREMIUM 7D"), ("branding_14", "rare", "BRANDING 14D"), ("role_14", "rare", "CUSTOM ROLE 14D"), ("tag_santa", "epic", "SANTA'S HELPER TAG"),
          ("acct_premium_14", "epic", "ACCOUNT PREMIUM 14D"), ("srv_premium_14", "epic", "SERVER PREMIUM 14D"), ("srv_ultra_3", "epic", "SERVER ULTRA 3D"), ("branding_30", "epic", "BRANDING 30D"),
          ("role_30", "epic", "CUSTOM ROLE 30D"), ("srv_ultra_7", "legendary", "SERVER ULTRA 7D"), ("srv_ultra_14", "legendary", "SERVER ULTRA 14D"), ("acct_premium_30", "legendary", "ACCOUNT PREMIUM 30D"),
          ("tag_legend", "legendary", "REX LEGEND TAG"), ("lifetime_ultra", "mythic", "FREE LIFETIME ULTRA"), ("tag_gift", "common", "GIFT GIVER TAG")]


def kind_of(pid):
    if pid in KIND:
        return KIND[pid]
    if pid.startswith("tag"):
        return "tag"
    if pid.startswith("acct"):
        return "premium"
    if pid.startswith("srv_premium"):
        return "server"
    if pid.startswith("srv_ultra"):
        return "ultra"
    if pid.startswith("branding"):
        return "brand"
    return "role"


def prize(pid, tier, label):
    S = 512
    lt, dk = TIER[tier]
    im = grad(S, S, dk, tuple(int(c * .45) for c in dk))
    rg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(rg).ellipse([S * .1, S * .08, S * .9, S * .88], fill=lt + (150,))
    im.paste(rg.filter(ImageFilter.GaussianBlur(60)), (0, 0), rg.filter(ImageFilter.GaussianBlur(60)))
    snow(im, 40, hash(pid) % 999)
    d = ImageDraw.Draw(im, "RGBA")
    d.rounded_rectangle([14, 14, S - 14, S - 14], radius=34, outline=lt + (255,), width=6)
    d.ellipse([S / 2 - 150, 70, S / 2 + 150, 370], fill=(255, 255, 255, 36))
    glyph(d, kind_of(pid), S / 2, 220, 120, tier)
    d.rounded_rectangle([40, 392, S - 40, 428], radius=18, fill=lt + (255,))
    d.text((S / 2, 410), tier.upper(), font=F(20), fill=(20, 20, 30), anchor="mm")
    # name, wrapped
    words, lines, cur = label.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=F(30)) > S - 80 and cur:
            lines.append(cur), None
            cur = w
        else:
            cur = t
    lines.append(cur)
    y = 466 if len(lines) == 1 else 448
    for ln in lines:
        d.text((S / 2, y), ln, font=F(30), fill=(255, 255, 255), anchor="mm")
        y += 34
    im.save(os.path.join(OUT, pid + ".png"), optimize=True)


CR = "/usr/share/fonts/truetype/google-fonts/ofl/crimsontext/CrimsonText-SemiBold.ttf"
FIRA = "/usr/share/fonts/truetype/google-fonts/ofl/firasans/FiraSans-SemiBold.ttf"
CRI = "/usr/share/fonts/truetype/google-fonts/ofl/crimsontext/CrimsonText-SemiBoldItalic.ttf"


def rex_logo(size, hat=True):
    lg = Image.open(os.path.join(OUT, "..", "rex-logo.png")).convert("RGBA").resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(lg, (0, 0), mask)
    if hat:                                     # a Santa hat on Rex
        big = Image.new("RGBA", (int(size * 1.3), int(size * 1.3)), (0, 0, 0, 0))
        big.paste(out, (int(size * .15), int(size * .3)))
        d = ImageDraw.Draw(big)
        s = size
        o = s * .27
        d.polygon([(s * .27, s * .62 - o), (s * .66, s * .08 - o * .2), (s * 1.0, s * .55 - o), (s * 1.06, s * .70 - o), (s * .24, s * .70 - o)], fill=(206, 32, 52))
        d.polygon([(s * .27, s * .62 - o), (s * .66, s * .08 - o * .2), (s * .52, s * .55 - o)], fill=(232, 70, 84))
        d.rounded_rectangle([s * .16, s * .60 - o, s * 1.12, s * .80 - o], radius=int(s * .1), fill=(250, 250, 252))
        d.ellipse([s * .60, s * .0, s * .80, s * .20], fill=(250, 250, 252))
        return big
    return out


def day_img(n):
    W, H = 900, 780
    im = T.night(W, H, seed=n)
    slots = T.draw_tree(im, W / 2, H * .90, H * .06, seed=5)
    d = ImageDraw.Draw(im, "RGBA")
    f = ImageFont.truetype(FIRA, 21)
    for (x, y), k in zip(slots, T.ORDER):
        T.door(d, x, y, k, "open" if k < n else "today" if k == n else "closed", 52 if k == n else 46, f)
    d.text((40, 36), "DAY %d" % n, font=ImageFont.truetype(CR, 56), fill=(245, 240, 226))
    d.text((40, 96), "of 25", font=ImageFont.truetype(CRI, 30), fill=(217, 180, 95))
    im.save(os.path.join(OUT, "day-%02d.png" % n), optimize=True)


def banner():
    W, H = 1200, 420
    im = T.night(W, H, seed=21)
    T.draw_tree(im, W * .90, H * .97, H * .02, seed=8, light_scale=1.1)
    T.draw_tree(im, W * .10, H * .97, H * .10, seed=9, baubles=True)
    d = ImageDraw.Draw(im, "RGBA")
    # gold rules like the site's Midwinter theme
    logo = rex_logo(108)
    im.paste(logo, (W // 2 - logo.width // 2, 4), logo)
    d.text((W / 2, 188), "Rex Advent Calendar", font=ImageFont.truetype(CR, 78), fill=(245, 240, 226), anchor="mm")
    d.line([(400, 242), (800, 242)], fill=(217, 180, 95, 170), width=2)
    d.text((W / 2, 285), "twenty-five doors, one prize a day", font=ImageFont.truetype(CRI, 36), fill=(233, 207, 140), anchor="mm")
    d.text((W / 2, 340), "WEBSITE + DISCORD  \u2022  ONE CLAIM PER DAY", font=ImageFont.truetype(FIRA, 19), fill=(186, 198, 184), anchor="mm")
    im.save(os.path.join(OUT, "banner.png"), optimize=True)


def merry():
    W, H = 1200, 630
    im = T.night(W, H, seed=30)
    T.draw_tree(im, W * .16, H * .96, H * .22, seed=4)
    T.draw_tree(im, W * .84, H * .96, H * .22, seed=6)
    d = ImageDraw.Draw(im, "RGBA")
    logo = rex_logo(150)
    im.paste(logo, (W // 2 - logo.width // 2, 40), logo)
    d.text((W / 2, 300), "Merry Christmas", font=ImageFont.truetype(CR, 116), fill=(245, 240, 226), anchor="mm")
    d.text((W / 2, 385), "from all of us at Rex", font=ImageFont.truetype(CRI, 48), fill=(233, 207, 140), anchor="mm")
    im.save(os.path.join(OUT, "merry-christmas.png"), optimize=True)


def locked():
    im = grad(640, 360, (30, 34, 50), (14, 16, 26))
    snow(im, 40, 3)
    d = ImageDraw.Draw(im, "RGBA")
    d.rounded_rectangle([250, 160, 390, 260], radius=14, fill=(120, 130, 160))
    d.arc([275, 95, 365, 195], 180, 360, fill=(120, 130, 160), width=16)
    d.ellipse([312, 195, 328, 211], fill=(30, 34, 50))
    d.text((320, 305), "COMING SOON", font=F(28), fill=(160, 170, 200), anchor="mm")
    im.save(os.path.join(OUT, "locked.png"), optimize=True)


if __name__ == "__main__":
    for pid, tier, label in PRIZES:
        prize(pid, tier, label)
    for n in range(1, 26):
        day_img(n)
    banner(), merry(), locked()
    print(len(os.listdir(OUT)), "images")
