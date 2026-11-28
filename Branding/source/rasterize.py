# Renders every platform PNG/ICO from the SVGs in OUT into PACK (repo-relative paths). Needs: pip install playwright pillow; playwright install chromium.
import os, io, math, shutil
from playwright.sync_api import sync_playwright
from PIL import Image
OUT=os.environ.get("OUT","out"); PACK=os.environ.get("PACK","pack")
shutil.rmtree(PACK, ignore_errors=True)
R="apps/windows/src-tauri/gen/android/app/src/main/res"
jobs=[]  # (dest, svg, w, h)
mac={"16x16":16,"16x16@2x":32,"32x32":32,"32x32@2x":64,"128x128":128,"128x128@2x":256,"256x256":256,"256x256@2x":512,"512x512":512,"512x512@2x":1024}
for k,v in mac.items(): jobs.append((f"App/Resources/Assets.xcassets/AppIcon.appiconset/icon_{k}.png","offerlane-icon.svg",v,v))
jobs.append(("App/Resources/Assets.xcassets/Logo.imageset/logo.png","offerlane-icon.svg",512,512))
jobs.append(("Branding/offerlane-icon-512.png","offerlane-icon.svg",512,512))
jobs.append(("Branding/offerlane-icon-1024.png","offerlane-icon.svg",1024,1024))
jobs.append(("Branding/offerlane-ios-1024.png","offerlane-ios.svg",1024,1024))
jobs.append(("Branding/offerlane-social.png","offerlane-social.svg",1280,640))
jobs.append(("Branding/offerlane-mark-dark.png","offerlane-mark-dark.svg",1024,1024))
for n in (16,32,48,128): jobs.append((f"apps/extension/public/icons/{n}.png","offerlane-tile-flat.svg",n,n))
jobs.append(("apps/windows/src-tauri/icons/128x128.png","offerlane-tile-flat.svg",128,128))
jobs.append(("apps/web/public/apple-touch-icon.png","offerlane-tile-flat.svg",180,180))
jobs.append(("apps/web/public/icon-192.png","offerlane-tile-flat.svg",192,192))
jobs.append(("apps/web/public/icon-512.png","offerlane-tile-flat.svg",512,512))
legacy={"mdpi":48,"hdpi":72,"xhdpi":96,"xxhdpi":144,"xxxhdpi":192}; fg={"mdpi":108,"hdpi":162,"xhdpi":216,"xxhdpi":324,"xxxhdpi":432}
for d,n in legacy.items():
    jobs.append((f"{R}/mipmap-{d}/ic_launcher.png","offerlane-tile-flat.svg",n,n))
    jobs.append((f"{R}/mipmap-{d}/ic_launcher_round.png","offerlane-round.svg",n,n))
    jobs.append((f"{R}/mipmap-{d}/ic_launcher_foreground.png","offerlane-fg.svg",fg[d],fg[d]))
# extra svgs
flat=open(f"{OUT}/offerlane-tile-flat.svg").read()
# round launcher: circle clip of the flat tile
rnd=flat.replace('<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#bg)"/>','<circle cx="512" cy="512" r="412" fill="url(#bg)"/>').replace('<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#glow)"/>','<circle cx="512" cy="512" r="412" fill="url(#glow)"/>').replace('<rect x="101.5" y="101.5" width="821" height="821" rx="184.5" fill="none" stroke="#fff" stroke-opacity="0.09" stroke-width="3"/>','')
open(f"{OUT}/offerlane-round.svg","w").write(rnd)
mk=open(f"{OUT}/offerlane-mark-dark.svg").read().replace('translate(512 512) scale(1.0)','translate(512 512) scale(1.15)')
open(f"{OUT}/offerlane-fg.svg","w").write(mk)
def put(dest,data):
    p=os.path.join(PACK,dest); os.makedirs(os.path.dirname(p),exist_ok=True); open(p,"wb").write(data)
with sync_playwright() as pw:
    b=pw.chromium.launch(); cache={}
    def render(svg,w,h):
        pg=b.new_page(viewport={"width":w,"height":h},device_scale_factor=1)
        pg.set_content(f"<body style='margin:0;background:transparent'><img src='file:///{os.path.abspath(OUT)}/{svg}' style='width:{w}px;height:{h}px;display:block'></body>")
        pg.goto(f"file://{os.path.abspath(OUT)}/{svg}")  # direct svg load for exact vector render
        pg.set_viewport_size({"width":w,"height":h})
        pg.evaluate(f"()=>{{const s=document.documentElement; s.setAttribute('width','{w}'); s.setAttribute('height','{h}');}}")
        png=pg.screenshot(omit_background=True); pg.close(); return png
    for dest,svg,w,h in jobs:
        put(dest, render(svg,w,h))
    # windows .ico
    ico_sizes=[16,24,32,48,64,256]; imgs=[Image.open(io.BytesIO(render("offerlane-tile-flat.svg",s,s))).convert("RGBA") for s in ico_sizes]
    buf=io.BytesIO(); imgs[-1].save(buf,format="ICO",sizes=[(s,s) for s in ico_sizes],append_images=imgs[:-1]); put("apps/windows/src-tauri/icons/icon.ico",buf.getvalue())
    b.close()
# svg + text assets
for n in ["offerlane-icon.svg","offerlane-wordmark-light.svg","offerlane-wordmark-dark.svg","offerlane-social.svg","offerlane-mark-dark.svg","offerlane-mark-light.svg","offerlane-tile-flat.svg","offerlane-ios.svg"]:
    put(f"Branding/{n}", open(f"{OUT}/{n}","rb").read())
put("apps/web/public/favicon.svg", open(f"{OUT}/offerlane-tile-flat.svg","rb").read())
# android vector drawables (solid colours; PNG foregrounds carry the gradient)
k=108/1024*1.15
def tx(x,y): return ((x-512)*k+54,(y-512)*k+54)
s_=tx(709,477); e_=tx(547,315); rr=200*k
dx,dy=tx(660,364); r=46*k
g0=tx(300,780); g1=tx(780,260)
fgxml=f'''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:pathData="M{s_[0]:.2f},{s_[1]:.2f}A{rr:.2f},{rr:.2f} 0 1,1 {e_[0]:.2f},{e_[1]:.2f}"
        android:strokeWidth="{112*k:.2f}"
        android:strokeLineCap="round">
        <aapt:attr name="android:strokeColor">
            <gradient
                android:startX="{g0[0]:.2f}"
                android:startY="{g0[1]:.2f}"
                android:endX="{g1[0]:.2f}"
                android:endY="{g1[1]:.2f}"
                android:type="linear">
                <item android:color="#FF6366F1" android:offset="0.0" />
                <item android:color="#FFA5B4FC" android:offset="0.55" />
                <item android:color="#FFE0E7FF" android:offset="1.0" />
            </gradient>
        </aapt:attr>
    </path>
    <path
        android:fillColor="#FF6EE7B7"
        android:pathData="M{dx-r:.2f},{dy:.2f}a{r:.2f},{r:.2f} 0 1,0 {2*r:.2f},0a{r:.2f},{r:.2f} 0 1,0 -{2*r:.2f},0z" />
</vector>
'''
put(f"{R}/drawable-v24/ic_launcher_foreground.xml",fgxml.encode())
bgxml='''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path android:pathData="M0,0h108v108h-108z">
        <aapt:attr name="android:fillColor">
            <gradient
                android:startX="20"
                android:startY="0"
                android:endX="88"
                android:endY="108"
                android:type="linear">
                <item android:color="#FF17162E" android:offset="0.0" />
                <item android:color="#FF07070F" android:offset="1.0" />
            </gradient>
        </aapt:attr>
    </path>
</vector>
'''
put(f"{R}/drawable/ic_launcher_background.xml",bgxml.encode())
print(sum(len(f) for _,_,f in os.walk(PACK)), "files")
