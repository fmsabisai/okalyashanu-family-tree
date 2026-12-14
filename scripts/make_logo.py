"""Generates the Okalyashanu pearl-millet (mahangu) logo SVGs.
Three millet heads = parents and the generations growing from one root."""
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'icons')
os.makedirs(OUT, exist_ok=True)

HEAD = ("M256 56 C 284 56 288 92 288 122 L 288 220 C 288 240 274 250 256 250 "
        "C 238 250 224 240 224 220 L 224 122 C 224 92 228 56 256 56 Z")

def grains(cls):
    import random
    rnd = random.Random(7)
    out = []
    row = 0
    y = 62
    cols = ['#FFE58A', '#F7C531', '#E3A300', '#FFD54F', '#C98A00']
    while y < 250:
        off = 4 if row % 2 else 0
        x = 222 + off
        while x < 292:
            c = rnd.choice(cols)
            r = 3.1 + rnd.random() * 0.9
            out.append(f'<circle class="{cls}" cx="{x + rnd.uniform(-.8,.8):.1f}" cy="{y + rnd.uniform(-.8,.8):.1f}" r="{r:.1f}" fill="{c}"/>')
            x += 8
        y += 6.5
        row += 1
    return ''.join(out)

def head(idx, transform):
    return f'''<g class="lg-head lg-head-{idx}" transform="{transform}">
      <g class="lg-head-in">
        <rect x="252" y="246" width="8" height="16" rx="3" fill="#5E8F2E"/>
        <path d="{HEAD}" fill="#F2B705"/>
        <g clip-path="url(#hc{idx})">{grains('lg-grain')}
          <rect x="222" y="50" width="70" height="210" fill="url(#shade)"/></g>
        <path d="{HEAD}" fill="none" stroke="#8A5A00" stroke-opacity=".35" stroke-width="2"/>
      </g></g>'''

def mark(with_defs=True):
    defs = f'''<defs>
    <linearGradient id="leaf" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3F7A1F"/><stop offset="1" stop-color="#9BCB4F"/></linearGradient>
    <linearGradient id="leaf2" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#356B18"/><stop offset="1" stop-color="#7DB33A"/></linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#5a3500" stop-opacity=".35"/></linearGradient>
    <clipPath id="hc0"><path d="{HEAD}"/></clipPath><clipPath id="hc1"><path d="{HEAD}"/></clipPath><clipPath id="hc2"><path d="{HEAD}"/></clipPath>
  </defs>''' if with_defs else ''
    L = "translate(168,300) rotate(-21) scale(.8) translate(-256,-262)"
    R = "translate(344,300) rotate(21) scale(.8) translate(-256,-262)"
    return f'''{defs}
  <g class="lg-mark">
    <ellipse class="lg-soil" cx="256" cy="458" rx="150" ry="12" fill="#FEC017" opacity=".45"/>
    <path class="lg-soil-line" d="M120 458 Q256 440 392 458" fill="none" stroke="#FEC017" stroke-width="6" stroke-linecap="round"/>
    <g class="lg-stems" fill="none" stroke="#6FA236" stroke-width="10" stroke-linecap="round">
      <path class="lg-stem" pathLength="1" d="M256 452 C 256 380 256 320 256 262"/>
      <path class="lg-stem" pathLength="1" d="M250 452 C 238 390 205 345 168 300"/>
      <path class="lg-stem" pathLength="1" d="M262 452 C 274 390 307 345 344 300"/>
    </g>
    <g class="lg-leaves">
      <path class="lg-leaf lg-leaf-1" d="M254 444 C 196 424 132 396 78 326 C 140 366 200 392 256 412 Z" fill="url(#leaf)"/>
      <path class="lg-leaf lg-leaf-2" d="M258 444 C 316 424 380 396 434 326 C 372 366 312 392 256 412 Z" fill="url(#leaf)"/>
      <path class="lg-leaf lg-leaf-3" d="M254 454 C 204 448 146 452 92 482 C 140 440 200 428 256 432 Z" fill="url(#leaf2)"/>
      <path class="lg-leaf lg-leaf-4" d="M258 454 C 308 448 366 452 420 482 C 372 440 312 428 256 432 Z" fill="url(#leaf2)"/>
      <path class="lg-leaf lg-leaf-5" d="M256 372 C 284 344 310 330 338 326 C 312 342 288 362 258 392 Z" fill="url(#leaf2)"/>
    </g>
    {head(1, L)}
    {head(2, R)}
    {head(0, "translate(0,0)")}
  </g>'''

def icon(full_bleed=False, scale=1.0):
    bg = ('<rect width="512" height="512" fill="url(#bg)"/>' if full_bleed else
          '<rect width="512" height="512" rx="112" fill="url(#bg)"/>')
    s = scale; t = 256 * (1 - s)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4F7FE6"/><stop offset=".55" stop-color="#7A5BE0"/><stop offset="1" stop-color="#C2367F"/></linearGradient>
  <radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FEC017" stop-opacity=".45"/><stop offset="1" stop-color="#FEC017" stop-opacity="0"/></radialGradient></defs>
  {bg}
  <g transform="translate({t},{t}) scale({s})">
  <circle cx="256" cy="170" r="190" fill="url(#sun)"/>
  {mark()}
  </g>
</svg>'''

with open(os.path.join(OUT, 'icon.svg'), 'w') as f: f.write(icon(False, .92))
with open(os.path.join(OUT, 'icon-square.svg'), 'w') as f: f.write(icon(True, .92))
with open(os.path.join(OUT, 'icon-maskable.svg'), 'w') as f: f.write(icon(True, .70))
with open(os.path.join(OUT, 'logo-mark.svg'), 'w') as f:
    f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="40 40 432 460">{mark()}</svg>')
# fragment for inline splash
print('ok')

# inject the mark into the splash screen of index.html (between MARK comments)
import re
idx = os.path.join(os.path.dirname(__file__), '..', 'docs', 'index.html')
html = open(idx, encoding='utf8').read()
html = re.sub(r'<!--MARK-->.*?(<!--/MARK-->)?(?=</svg>)', lambda m: '<!--MARK-->' + mark() + '<!--/MARK-->', html, count=1, flags=re.S)
open(idx, 'w', encoding='utf8').write(html)
print('splash injected')
