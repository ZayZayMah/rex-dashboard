"""Draws the Roblox Studio guide pictures (simple illustrations, not screenshots) into public/img/dev/."""
import os
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "img", "dev")
BG, PANEL, BAR, LINE, TXT, DIM, HI = "#2b2d31", "#232428", "#1b1c1f", "#3a3d44", "#e6e8ec", "#8f94a0", "#ffb020"
FONT = "font-family='Segoe UI,Arial,sans-serif'"

def head(w=860, h=480):
    return (f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {w} {h}' role='img' {FONT}>"
            f"<rect width='{w}' height='{h}' rx='10' fill='{BG}'/>")

def t(x, y, s, size=13, fill=TXT, weight=400, anchor="start"):
    s = s.replace("&", "&amp;").replace("<", "&lt;")
    return f"<text x='{x}' y='{y}' font-size='{size}' fill='{fill}' font-weight='{weight}' text-anchor='{anchor}'>{s}</text>"

def box(x, y, w, h, fill=PANEL, r=6, stroke=LINE, sw=1):
    return f"<rect x='{x}' y='{y}' width='{w}' height='{h}' rx='{r}' fill='{fill}' stroke='{stroke}' stroke-width='{sw}'/>"

def titlebar(name="Place1 - Roblox Studio"):
    return box(0, 0, 860, 30, BAR, 10, BAR) + t(14, 20, name, 12, DIM) + "<circle cx='820' cy='15' r='5' fill='#e5484d'/><circle cx='800' cy='15' r='5' fill='#f5a524'/><circle cx='780' cy='15' r='5' fill='#3ddc84'/>"

def ribbon(active="HOME"):
    out = box(0, 30, 860, 58, "#202226", 0, LINE)
    for i, n in enumerate(["FILE", "HOME", "MODEL", "AVATAR", "TEST", "VIEW", "PLUGINS"]):
        c = TXT if n == active else DIM
        out += t(16 + i * 78, 50, n, 11, c, 700 if n == active else 500)
        if n == active:
            out += f"<rect x='{14 + i * 78}' y='54' width='40' height='2' fill='{HI}'/>"
    return out

def callout(x, y, n, text, w=250, dx=0, dy=0, tx=None, ty=None):
    # numbered circle at (x,y), label box, arrow
    lx, ly = (tx if tx is not None else x + 40), (ty if ty is not None else y - 14)
    out = f"<line x1='{x}' y1='{y}' x2='{lx}' y2='{ly + 14}' stroke='{HI}' stroke-width='2.5'/>"
    out += f"<circle cx='{x}' cy='{y}' r='13' fill='{HI}'/>" + t(x, y + 5, str(n), 15, "#1b1c1f", 800, "middle")
    out += box(lx, ly, w, 30, "#1b1c1f", 8, HI, 2) + t(lx + 12, ly + 20, text, 13, TXT, 700)
    return out

def explorer(x=600, y=96, hi=None, open_menu=False):
    out = box(x, y, 250, 250, PANEL) + box(x, y, 250, 24, "#2a2c31", 6) + t(x + 10, y + 16, "Explorer", 12, TXT, 700)
    rows = ["Workspace", "Players", "Lighting", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPlayer"]
    for i, n in enumerate(rows):
        yy = y + 30 + i * 26
        if n == hi:
            out += f"<rect x='{x + 4}' y='{yy - 4}' width='242' height='24' rx='4' fill='#3b3320' stroke='{HI}' stroke-width='2'/>"
        out += f"<rect x='{x + 24}' y='{yy + 2}' width='12' height='12' rx='2' fill='{'#5aa9ff' if n != 'ServerScriptService' else '#7ee787'}'/>" + t(x + 44, yy + 13, n, 12.5, TXT)
    return out

def viewport():
    out = box(12, 96, 570, 330, "#3d5a80", 4)
    out += "<polygon points='12,330 582,330 582,426 12,426' fill='#4d7c4a'/>"
    out += "<rect x='230' y='255' width='90' height='75' fill='#c9ccd1'/><rect x='250' y='282' width='24' height='48' fill='#7a5230'/>"
    return out

def foot(label="Illustration of Roblox Studio. Colours and button positions can differ a little in your version."):
    return t(430, 470, label, 11, DIM, 400, "middle") + "</svg>"

def save(name, body):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(body)

# 1. where things are
save("studio-1-explorer.svg", head() + titlebar() + ribbon() + viewport() + explorer(hi="ServerScriptService") + box(600, 354, 250, 72, PANEL) + t(612, 372, "Properties", 12, TXT, 700)
     + callout(790, 215, 1, "ServerScriptService", 220, tx=612, ty=432) + t(20, 118, "Game view", 12, "#fff", 700)
     + t(612, 396, "If you can't see Explorer: VIEW > Explorer", 11, DIM) + foot())

# 2. insert a script
menu = box(430, 190, 230, 150, "#1f2024", 6, LINE) 
for i, (n, sel) in enumerate([("Cut", 0), ("Copy", 0), ("Paste Into", 0), ("Insert Object", 1), ("Group", 0), ("Rename", 0)]):
    yy = 198 + i * 24
    if sel:
        menu += f"<rect x='434' y='{yy - 2}' width='222' height='22' rx='4' fill='#3b3320' stroke='{HI}' stroke-width='2'/>"
    menu += t(446, yy + 14, n, 12.5, TXT) + (t(640, yy + 14, ">", 12, DIM) if n == "Insert Object" else "")
sub = box(662, 214, 170, 100, "#1f2024", 6, LINE)
for i, (n, sel) in enumerate([("Part", 0), ("Script", 1), ("LocalScript", 0), ("ModuleScript", 0)]):
    yy = 222 + i * 22
    if sel:
        sub += f"<rect x='666' y='{yy - 2}' width='162' height='20' rx='4' fill='#3b3320' stroke='{HI}' stroke-width='2'/>"
    sub += t(678, yy + 13, n, 12.5, TXT, 700 if sel else 400)
save("studio-2-insert.svg", head() + titlebar() + ribbon() + viewport() + explorer(x=180, y=96, hi="ServerScriptService") + menu + sub
     + callout(172, 242, 1, "Right-click ServerScriptService", 250, tx=20, ty=420) + callout(690, 300, 2, "Insert Object > Script", 200, tx=620, ty=344)
     + t(612, 420, "Use Script, not LocalScript.", 12, HI, 700) + foot())

# 3. paste the script
code = box(12, 96, 836, 330, "#1e1f22", 4)
code += box(12, 96, 160, 26, "#2a2c31", 4) + t(24, 114, "Script", 12, TXT, 700) + box(176, 96, 130, 26, "#26272b", 4) + t(188, 114, "RexBridge  x", 12, DIM)
for i in range(1, 15):
    yy = 140 + i * 20 - 20
    code += t(24, yy + 12, str(i), 11, "#585d68") + f"<rect x='56' y='{yy + 3}' width='{[420, 300, 380, 200, 460, 340, 280, 400, 250, 360, 300, 220, 410, 150][i - 1]}' height='9' rx='4' fill='{'#7aa2f7' if i % 3 == 0 else '#5a5f6b'}' opacity='0.8'/>"
save("studio-3-paste.svg", head() + titlebar() + ribbon() + code
     + callout(600, 170, 1, "Select everything and delete it", 250, tx=560, ty=130) + callout(420, 300, 2, "Paste Rex's script (Ctrl+V)", 250, tx=470, ty=340)
     + t(20, 452, "Rename the script RexBridge so you can find it later (select it, press F2).", 12, HI, 700) + foot())

# 4. allow http requests
dlg = box(150, 100, 560, 320, "#222327", 8, LINE, 2) + box(150, 100, 560, 34, "#2a2c31", 8, LINE) + t(168, 123, "Game Settings", 14, TXT, 700)
for i, n in enumerate(["Basic Info", "Permissions", "Monetization", "Avatar", "Security", "Localization"]):
    yy = 150 + i * 36
    if n == "Security":
        dlg += f"<rect x='158' y='{yy - 4}' width='140' height='30' rx='5' fill='#3b3320' stroke='{HI}' stroke-width='2'/>"
    dlg += t(172, yy + 16, n, 13, TXT, 700 if n == "Security" else 400)
dlg += t(330, 168, "Security", 15, TXT, 700) + t(330, 200, "Allow HTTP Requests", 13.5, TXT) + t(330, 218, "Lets scripts talk to websites such as Rex.", 11.5, DIM)
dlg += f"<rect x='620' y='186' width='54' height='28' rx='14' fill='#3ddc84'/><circle cx='660' cy='200' r='11' fill='#fff'/>"
dlg += t(330, 256, "Enable Studio Access to API Services", 13.5, DIM) + "<rect x='620' y='242' width='54' height='28' rx='14' fill='#4a4d55'/><circle cx='634' cy='256' r='11' fill='#bbb'/>"
dlg += box(540, 372, 74, 30, "#3b82f6", 6, "#3b82f6") + t(577, 392, "Save", 13, "#fff", 700, "middle") + box(622, 372, 74, 30, "#33353b", 6) + t(659, 392, "Cancel", 13, TXT, 400, "middle")
save("studio-4-http.svg", head() + titlebar() + ribbon("HOME") + dlg + callout(312, 290, 1, "Open Security", 150, tx=20, ty=232) + callout(692, 200, 2, "Turn this ON", 150, tx=708, ty=150)
     + callout(528, 387, 3, "Press Save", 130, tx=716, ty=380) + t(20, 452, "Open it with HOME > Game Settings (the cog icon). Publish the game first if it is greyed out.", 12, HI, 700) + foot())

# 5. test and publish
rib = ribbon("TEST") + box(14, 62, 70, 22, "#2f6f3e", 4, "#3ddc84", 2) + t(49, 77, "Play", 12, "#fff", 700, "middle") + box(92, 62, 70, 22, "#33353b", 4) + t(127, 77, "Stop", 12, TXT, 400, "middle")
out = box(12, 300, 836, 126, "#1e1f22", 4) + box(12, 300, 836, 24, "#2a2c31", 4) + t(24, 317, "Output", 12, TXT, 700)
out += t(24, 346, "[Rex] Bridge started.", 12.5, "#7ee787", 700) + t(24, 368, "[Rex] Polling every 5 seconds", 12.5, DIM)
save("studio-5-test.svg", head() + titlebar() + rib + viewport().replace("height='330'", "height='200'") + out
     + callout(49, 86, 1, "Press Play (or Run)", 190, tx=100, ty=100) + callout(430, 346, 2, "Look for the green [Rex] lines", 250, tx=460, ty=270)
     + t(20, 452, "Then come back to the Rex page. It says Connected when it sees your game.", 12, HI, 700) + foot())

# 6. scanner (command bar)
cb = box(12, 330, 836, 40, "#1e1f22", 4, HI, 2) + t(24, 355, "> paste the Rex scanner here and press Enter", 12.5, DIM)
out6 = box(12, 376, 836, 70, "#1e1f22", 4) + t(24, 396, "===== REX SCAN START =====", 12, "#7ee787", 700) + t(24, 414, "{ \"leaderstats\": [\"Coins\"], ... }", 12, DIM) + t(24, 434, "===== REX SCAN END =====", 12, "#7ee787", 700)
save("studio-6-scanner.svg", head() + titlebar() + ribbon("VIEW") + box(12, 62, 120, 22, "#33353b", 4, HI, 2) + t(72, 77, "Command Bar", 12, TXT, 700, "middle") + viewport().replace("height='330'", "height='220'") + cb + out6
     + callout(72, 86, 1, "VIEW > Command Bar", 190, tx=150, ty=96) + callout(430, 350, 2, "Paste, press Enter", 190, tx=480, ty=290) + callout(430, 410, 3, "Copy everything between the two lines", 330, tx=470, ty=448 - 24)
     + foot("Illustration of Roblox Studio."))
print("ok")
