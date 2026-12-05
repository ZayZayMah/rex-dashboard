"""Painted Christmas tree for the Advent art (original, Pillow). Layered drooping branches with real needle strokes, lights, baubles, snow."""
import math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
ROWS = [1, 2, 3, 4, 5, 5, 5]                  # door layout, top to bottom (25 doors)
ORDER = [24, 9, 17, 3, 20, 12, 15, 6, 22, 11, 19, 8, 14, 4, 2, 23, 13, 5, 18, 10, 16, 7, 21, 1, 25]  # which day sits in which slot (matches the website)
TIERS = 7


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def night(W, H, seed=3):
    """Midwinter: deep evergreen night, gold moon-glow, bokeh, snowy ground."""
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=lerp((11, 30, 24), (4, 12, 9), t))
    r = random.Random(seed)
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    g.ellipse([W * .30, -H * .10, W * .70, H * .60], fill=(217, 180, 95, 34))
    for _ in range(26):                              # bokeh lights far away
        x, y, s = r.randrange(W), r.randrange(int(H * .75)), r.randrange(int(H * .02), int(H * .06))
        c = r.choice([(255, 214, 120), (255, 120, 120), (120, 220, 170), (255, 240, 200)])
        g.ellipse([x - s, y - s, x + s, y + s], fill=c + (r.randrange(25, 70),))
    glow = glow.filter(ImageFilter.GaussianBlur(H * .012))
    im.paste(glow, (0, 0), glow)
    d = ImageDraw.Draw(im, "RGBA")
    for _ in range(int(W * H / 5200)):
        x, y = r.randrange(W), r.randrange(H)
        s = r.choice([1, 1, 2, 2, 3])
        d.ellipse([x, y, x + s, y + s], fill=(255, 255, 255, r.randrange(70, 230)))
    # distant tree silhouettes
    for k in range(14):
        x = r.randrange(-30, W + 30)
        h = r.randrange(int(H * .2), int(H * .4))
        w = h * .32
        yb = H * .86
        d.polygon([(x, yb - h), (x - w, yb), (x + w, yb)], fill=(6, 20, 14, 255))
    # snowy ground
    pts = [(0, H)]
    for i in range(0, W + 20, 20):
        pts.append((i, H * .88 + math.sin(i / W * 6.0 + .6) * H * .012))
    pts.append((W, H))
    d.polygon(pts, fill=(222, 234, 240))
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon(pts, fill=(255, 255, 255, 0))
    return im


def draw_tree(im, cx, base_y, top_y, seed=5, lights=True, baubles=True, light_scale=1.0):
    """Paints a full, fluffy tree: stacked tiers, thousands of needle strokes, drooping bough tips, snow, lights, baubles, star.
    Returns the 25 door slots [(x, y)] in ORDER layout."""
    S = 2
    W, H = im.size
    big = im.resize((W * S, H * S), Image.LANCZOS).convert("RGBA")
    d = ImageDraw.Draw(big, "RGBA")
    r = random.Random(seed)
    cx, base_y, top_y = cx * S, base_y * S, top_y * S
    height = base_y - top_y
    max_w = height * .40
    trunk_w = height * .04
    d.rectangle([cx - trunk_w, base_y - height * .10, cx + trunk_w, base_y + height * .02], fill=(62, 40, 22, 255))
    d.rectangle([cx - trunk_w * .4, base_y - height * .10, cx + trunk_w * .1, base_y + height * .02], fill=(98, 64, 34, 255))
    tier_len = height * .93 / TIERS
    tiers = []
    for i in range(TIERS):
        y0 = top_y + height * .04 + i * tier_len * .82
        w = max_w * (0.30 + 0.70 * (i + 1) / TIERS)
        tiers.append((y0, tier_len * 1.28, w))
    boughs = []
    for i in range(TIERS - 1, -1, -1):             # bottom first so upper tiers overlap
        y0, tl, w = tiers[i]
        hw = lambda y: w * (0.22 + 0.78 * min(1.0, max(0.0, (y - y0) / tl)))
        # dark body with a scalloped, drooping bottom
        body = [(cx, y0 - tl * .06)]
        for k in range(0, 41):
            u = k / 40
            x = cx - w + u * 2 * w
            sc = abs(math.sin(u * math.pi * 7)) * tl * .10
            body.append((x, y0 + tl - sc + (abs(u - .5) * 2) ** 2 * tl * .0))
        body.append((cx, y0 - tl * .06))
        d.polygon(body, fill=(9, 42, 26, 255))
        n = int(2600 + i * 700)
        for _ in range(n):
            y = y0 + (r.random() ** .8) * tl
            h = hw(y)
            x = cx + r.uniform(-h, h)
            edge = abs(x - cx) / max(h, 1)
            L = tl * r.uniform(.07, .16) * (.8 + edge * .6)
            side = 1 if x >= cx else -1
            lit = max(0.0, min(1.0, (1 - (y - y0) / tl) * .5 + (.35 if x < cx else 0) + r.random() * .5))
            col = lerp((14, 70, 40), (74, 178, 100), lit * (0.55 + 0.45 * edge)) + (255,)
            ex = x + side * L * r.uniform(.2, .7)
            ey = y + L * r.uniform(.6, 1.0)
            d.line([(x, y), (ex, ey)], fill=col, width=max(2, int(tl * .018)))
        for _ in range(int(60 + i * 12)):           # pointed boughs hanging off the lower edge
            u = r.random()
            x = cx - w * (0.97) + u * 2 * w * .97
            y = y0 + tl - abs(math.sin(u * math.pi * 7)) * tl * .10 - tl * .02
            side = 1 if x >= cx else -1
            for k in range(6):
                c = lerp((18, 88, 48), (92, 190, 112), r.random())
                a = math.radians(90 + side * r.uniform(5, 55))
                L = tl * r.uniform(.10, .22)
                d.line([(x, y), (x + math.cos(a) * L * side * -1 * -1, y + abs(math.sin(a)) * L)], fill=c + (255,), width=max(2, int(tl * .02)))
            if r.random() < .6:
                boughs.append((x, y))
        # snow resting on the bough tips
        for _ in range(int(14 + i * 4)):
            u = r.random()
            x = cx - w + u * 2 * w
            y = y0 + tl * r.uniform(.55, .98) - abs(math.sin(u * math.pi * 7)) * tl * .10
            rr = tl * r.uniform(.018, .036)
            d.ellipse([x - rr * 1.6, y - rr, x + rr * 1.6, y + rr], fill=(240, 248, 252, 235))
    # lights: garlands that sag between the tier edges
    if lights:
        glow = Image.new("RGBA", big.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        cols = [(255, 214, 110), (255, 110, 110), (130, 225, 255), (255, 255, 230), (150, 255, 170)]
        for i in range(TIERS):
            y0, tl, w = tiers[i]
            for g_ in range(2):
                yy = y0 + tl * (0.45 + g_ * .3)
                pts = []
                for k in range(0, 23):
                    u = k / 22
                    h = w * (0.22 + 0.78 * min(1, (yy - y0) / tl)) * .9
                    pts.append((cx - h + u * 2 * h, yy + math.sin(u * math.pi) * tl * .10 + math.sin(u * math.pi * 3) * tl * .02))
                d.line(pts, fill=(30, 40, 30, 200), width=2)
                for k in range(1, 22, 2):
                    x, y = pts[k]
                    c = cols[r.randrange(len(cols))]
                    rad = height * .0065 * light_scale
                    gd.ellipse([x - rad * 5, y - rad * 5, x + rad * 5, y + rad * 5], fill=c + (80,))
                    d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=c + (255,))
        glow = glow.filter(ImageFilter.GaussianBlur(height * .008))
        big = Image.alpha_composite(big, glow)
        d = ImageDraw.Draw(big, "RGBA")
    if baubles:
        for _ in range(24):
            i = r.randrange(TIERS)
            y0, tl, w = tiers[i]
            y = y0 + tl * r.uniform(.55, .95)
            h = w * (0.22 + 0.78 * min(1, (y - y0) / tl))
            x = cx + r.uniform(-h, h) * .85
            rad = height * r.uniform(.009, .014)
            c = r.choice([(214, 40, 60), (230, 180, 70), (70, 150, 230), (240, 240, 245), (190, 120, 240)])
            d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=c + (255,))
            d.ellipse([x - rad * .6, y - rad * .65, x - rad * .1, y - rad * .15], fill=(255, 255, 255, 210))
            d.line([(x, y - rad), (x, y - rad * 1.7)], fill=(235, 205, 120, 255), width=2)
    # door slots: rows centred on the tree, widths follow the silhouette
    for ri, n in enumerate(ROWS):
        y = top_y + height * (0.16 + ri * 0.125)
        h = max_w * (0.20 + 0.80 * (y - top_y) / (height * .95)) * .78
        for k in range(n):
            x = cx if n == 1 else cx + (k / (n - 1) - .5) * 2 * h * min(1.0, .42 + n * .12)
            slots.append((x / S, y / S)) if False else None
    slots = []
    for ri, n in enumerate(ROWS):
        y = top_y + height * (0.16 + ri * 0.108)
        h = max_w * (0.20 + 0.80 * (y - top_y) / (height * .95)) * .72
        for k in range(n):
            x = cx if n == 1 else cx + (k / (n - 1) - .5) * 2 * h * min(1.0, .35 + n * .13)
            slots.append((x / S, y / S))
    # star
    sx, sy = cx, top_y + height * .005
    gl = Image.new("RGBA", big.size, (0, 0, 0, 0))
    ImageDraw.Draw(gl).ellipse([sx - height * .10, sy - height * .10, sx + height * .10, sy + height * .10], fill=(255, 214, 110, 130))
    gl = gl.filter(ImageFilter.GaussianBlur(height * .025))
    big = Image.alpha_composite(big, gl)
    d = ImageDraw.Draw(big, "RGBA")
    R = height * .05
    for rr, col in ((R, (255, 205, 80, 255)), (R * .55, (255, 240, 170, 255))):
        pts = []
        for i in range(10):
            a = math.radians(-90 + i * 36)
            q = rr if i % 2 == 0 else rr * .45
            pts.append((sx + q * math.cos(a), sy + q * math.sin(a)))
        d.polygon(pts, fill=col)
    out = big.resize((W, H), Image.LANCZOS).convert("RGB")
    im.paste(out)
    return slots


def door(d, x, y, n, state, s, font):
    """A numbered gift box. state: open | today | closed"""
    if state == "open":
        body, edge, txt = (244, 238, 222), (200, 190, 160), (120, 30, 40)
    elif state == "today":
        body, edge, txt = (255, 214, 100), (255, 245, 190), (110, 60, 0)
    else:
        body, edge, txt = (196, 36, 56), (255, 214, 120), (255, 245, 235)
    r = s * .5
    if state == "today":
        for k in range(6, 0, -1):
            d.rounded_rectangle([x - r - k * 3, y - r - k * 3, x + r + k * 3, y + r + k * 3], radius=int(r * .4), fill=(255, 214, 110, 14))
    d.rounded_rectangle([x - r, y - r, x + r, y + r], radius=int(r * .28), fill=body + (255,), outline=edge + (255,), width=max(2, int(s * .06)))
    d.rectangle([x - r * .12, y - r, x + r * .12, y + r], fill=edge + (200,))
    d.rectangle([x - r, y - r * .12, x + r, y + r * .12], fill=edge + (120,)) if state != "open" else None
    d.text((x, y + s * .02), str(n), font=font, fill=txt, anchor="mm")
