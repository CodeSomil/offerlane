# Regenerates Branding/*.svg (the Orbit mark). Needs: pip install uharfbuzz fonttools; Inter fonts (INTER_DIR). Rasters: rasterize.py.
import math, os, sys, json
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

OUT = os.environ.get("OUT", "out"); os.makedirs(OUT, exist_ok=True)
FD = os.environ.get("INTER_DIR", "/usr/share/fonts/opentype/inter/")  # needs Inter + InterDisplay .otf (OFL)

def text_path(txt, font_file, size, x, y, tracking=0.0):
    data = open(FD+font_file,"rb").read()
    face = hb.Face(data); font = hb.Font(face); upem = face.upem
    buf = hb.Buffer(); buf.add_str(txt); buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True, "liga": False})
    tt = TTFont(FD+font_file); gs = tt.getGlyphSet(); order = tt.getGlyphOrder()
    s = size/upem; cx = x; d = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = order[info.codepoint]
        pen = SVGPathPen(gs)
        tp = TransformPen(pen, (s,0,0,-s, cx+pos.x_offset*s, y))
        gs[name].draw(tp); d.append(pen.getCommands())
        cx += pos.x_advance*s + tracking*size
    return " ".join(d), cx - x - tracking*size

# ---- the mark (1024 canvas coordinates; bbox centre ~ (517,533))
MARK_BODY = '''<path d="M 709 477 A 200 200 0 1 1 547 315" fill="none" stroke="url(#{p}g1)" stroke-width="112" stroke-linecap="round"/>
<circle cx="660" cy="364" r="46" fill="url(#{p}g2)"/>'''
def grads(p, light=False):
    a = ("#3730A3","#4F46E5","#818CF8") if light else ("#6366F1","#A5B4FC","#E0E7FF")
    c = ("#059669","#10B981") if light else ("#10B981","#6EE7B7")
    return f'''<linearGradient id="{p}g1" gradientUnits="userSpaceOnUse" x1="300" y1="780" x2="780" y2="260"><stop offset="0" stop-color="{a[0]}"/><stop offset="0.55" stop-color="{a[1]}"/><stop offset="1" stop-color="{a[2]}"/></linearGradient>
<linearGradient id="{p}g2" gradientUnits="userSpaceOnUse" x1="614" y1="410" x2="706" y2="318"><stop offset="0" stop-color="{c[0]}"/><stop offset="1" stop-color="{c[1]}"/></linearGradient>'''
def mark(p="m", light=False, scale=1.0, cx=512, cy=512):
    dot = "#10B981" if light else "#6EE7B7"
    return f'<g transform="translate({cx} {cy}) scale({scale}) translate(-512 -512)">'+MARK_BODY.format(p=p,dot=dot)+'</g>'

TILE_DEFS = '''<linearGradient id="bg" x1="0.15" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="#17162E"/><stop offset="1" stop-color="#07070F"/></linearGradient>
<radialGradient id="glow" cx="0.5" cy="0.1" r="0.8"><stop offset="0" stop-color="#6366F1" stop-opacity="0.40"/><stop offset="1" stop-color="#6366F1" stop-opacity="0"/></radialGradient>
<radialGradient id="dotglow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#6EE7B7" stop-opacity="0.45"/><stop offset="1" stop-color="#6EE7B7" stop-opacity="0"/></radialGradient>
<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#05050D" flood-opacity="0.5"/></filter>'''
def tile_body(scale=1.0):
    return f'''<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#bg)"/>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#glow)"/>
<rect x="101.5" y="101.5" width="821" height="821" rx="184.5" fill="none" stroke="#fff" stroke-opacity="0.09" stroke-width="3"/>
<circle cx="{512+(660-512)*scale:.1f}" cy="{512+(364-512)*scale:.1f}" r="120" fill="url(#dotglow)"/>
{mark("m", False, scale)}'''
def svg(w,h,vb,body,defs=""): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="{vb}">\n<defs>\n{defs}\n</defs>\n{body}\n</svg>\n'
W = lambda p,s: open(os.path.join(OUT,p),"w").write(s)

# 1. app icon (macOS template geometry + soft shadow)
W("offerlane-icon.svg", svg(1024,1024,"0 0 1024 1024", f'<g filter="url(#shadow)">{tile_body()}</g>', TILE_DEFS+grads("m")))
# flat tile (no margin, no shadow) for extension / windows / android legacy
W("offerlane-tile-flat.svg", svg(824,824,"100 100 824 824", tile_body(), TILE_DEFS+grads("m")))
W("offerlane-ios.svg", svg(1024,1024,"0 0 1024 1024", tile_body().replace('x="100" y="100" width="824" height="824" rx="186"','x="0" y="0" width="1024" height="1024" rx="0"').replace('<rect x="101.5" y="101.5" width="821" height="821" rx="184.5" fill="none" stroke="#fff" stroke-opacity="0.09" stroke-width="3"/>','').replace('<g transform="translate(512 512) scale(1.0)','<g transform="translate(512 512) scale(1.22)'), TILE_DEFS+grads("m")))
# mark only (dark and light backgrounds)
W("offerlane-mark-dark.svg",  svg(512,512,"0 0 1024 1024", mark("m",False,1.0), grads("m")))
W("offerlane-mark-light.svg", svg(512,512,"0 0 1024 1024", mark("m",True,1.0), grads("m",True)))

# 2. wordmarks 760x200
def wordmark(light):
    ink = "#0B0B14" if light else "#F5F5FA"
    d, wtxt = text_path("offerlane","InterDisplay-Medium.otf",104,216,131,-0.018)
    m = f'<g transform="translate(8 -4) scale(0.2)">{mark("m",light,1.0,512,512)}</g>'
    # place mark: scale .2 -> 205px canvas; centred on x~100,y~100
    m = f'<g transform="translate(30.5 -2.5) scale(0.195)">{mark("m",light,1.0,512,512)}</g>'
    return svg(686,200,"0 0 686 200", m+f'<path d="{d}" fill="{ink}"/>', grads("m",light)), wtxt
a,wt = wordmark(True);  W("offerlane-wordmark-light.svg", a)
b,_  = wordmark(False); W("offerlane-wordmark-dark.svg", b)
print("wordmark text width", wt)

# 3. social card 1280x640
tag,_ = text_path("Your lane to what’s next.","InterDisplay-Medium.otf",44,510,372,-0.005)
name,_ = text_path("offerlane","InterDisplay-Medium.otf",132,504,290,-0.02)
sub,_ = text_path("Find roles  ·  Close skill gaps  ·  Prepare  ·  Apply  ·  Negotiate","Inter-SemiBold.otf",24,512,440,0.0)
soc_defs = TILE_DEFS+grads("m")+'''<linearGradient id="sbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0E0D20"/><stop offset="1" stop-color="#06060E"/></linearGradient>
<radialGradient id="sglow" cx="0.2" cy="0.3" r="0.7"><stop offset="0" stop-color="#4F46E5" stop-opacity="0.35"/><stop offset="1" stop-color="#4F46E5" stop-opacity="0"/></radialGradient>'''
soc = f'''<rect width="1280" height="640" fill="url(#sbg)"/><rect width="1280" height="640" fill="url(#sglow)"/>
<g transform="translate(150 172) scale(0.36) translate(-100 -100)">{tile_body()}</g>
<path d="{name}" fill="#F5F5FA"/><path d="{tag}" fill="#C7D2FE"/><path d="{sub}" fill="#8A8AA3"/>'''
W("offerlane-social.svg", svg(1280,640,"0 0 1280 640", soc, soc_defs))
json.dump({"ok":True}, open(os.path.join(OUT,"_ok.json"),"w"))
