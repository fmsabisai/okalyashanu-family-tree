"""Builds the Okalyashanu Family Tree user guides (PDF), the QR card, the WhatsApp messages and the
download page. Output goes to docs/guide/ so it is served by Firebase Hosting and GitHub Pages and
can be downloaded straight from GitHub.  Run:  python guide/build.py
"""
import base64, html, os, subprocess, shutil, pathlib
import segno
import videos

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'guide'
OUT = ROOT / 'docs' / 'guide'
TMP = SRC / '_build'
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
APP = 'https://okalyashanu-family-tree.web.app'
APP_SHORT = 'okalyashanu-family-tree.web.app'
REPO = 'https://github.com/fmsabisai/okalyashanu-family-tree'
APK = 'https://fmsabisai.github.io/okalyashanu-family-tree/downloads/okalyashanu-family-tree.apk'
GUIDES = APP + '/guide/'
OUT.mkdir(parents=True, exist_ok=True); TMP.mkdir(exist_ok=True)

LOGO = (ROOT / 'docs/icons/icon-512.png').resolve().as_uri()
def img(name): return (SRC / 'img' / name).resolve().as_uri()
def qr_svg(url, scale=10):
    q = segno.make(url, error='m')
    p = TMP / f'qr-{abs(hash(url))}.svg'
    q.save(str(p), scale=scale, border=0, dark='#16181d')
    return p.resolve().as_uri()

CSS = """
@page { size: A4; margin: 15mm 15mm 16mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 10.4pt/1.5 'Inter', system-ui, sans-serif; color: #16181d; margin: 0; }
h1 { font-size: 22pt; line-height: 1.15; margin: 0 0 6pt; letter-spacing: -.02em; }
h2 { font-size: 14.5pt; margin: 18pt 0 6pt; color: #1d6b45; letter-spacing: -.01em; break-after: avoid; }
h3 { font-size: 11pt; margin: 12pt 0 4pt; break-after: avoid; }
p { margin: 0 0 6pt; }
ul, ol { margin: 0 0 8pt; padding-left: 16pt; }
li { margin: 2pt 0; }
a { color: #1d6b45; text-decoration: none; font-weight: 600; }
.cover { display: flex; flex-direction: column; justify-content: space-between; height: 262mm; break-after: page; }
.cover .top { display: flex; align-items: center; gap: 12pt; }
.cover .top img { width: 64pt; }
.cover .brand { font-weight: 800; font-size: 14pt; letter-spacing: .02em; }
.cover .brand small { display: block; font-weight: 500; font-size: 9pt; color: #5b6070; letter-spacing: 0; }
.cover h1 { font-size: 34pt; margin-top: 40pt; }
.cover .sub { font-size: 13pt; color: #5b6070; max-width: 120mm; }
.cover .band { height: 6pt; width: 70pt; background: #e0a521; border-radius: 3pt; margin: 14pt 0; }
.cover .bottom { display: flex; gap: 16pt; align-items: center; border-top: 1px solid #e3e4e8; padding-top: 12pt; }
.cover .bottom img { width: 88pt; height: 88pt; }
.head { display: flex; align-items: center; gap: 10pt; border-bottom: 2px solid #1d6b45; padding-bottom: 8pt; margin-bottom: 12pt; }
.head img { width: 40pt; }
.head .t { font-weight: 800; font-size: 17pt; line-height: 1.1; }
.head .t small { display: block; font-size: 9pt; font-weight: 500; color: #5b6070; }
.head .qr { margin-left: auto; text-align: center; font-size: 7pt; color: #5b6070; }
.head .qr img { width: 52pt; height: 52pt; display: block; }
.steps { counter-reset: s; list-style: none; padding: 0; }
.steps > li { counter-increment: s; position: relative; padding: 0 0 0 26pt; margin: 0 0 8pt; }
.steps > li::before { content: counter(s); position: absolute; left: 0; top: 0; width: 18pt; height: 18pt; border-radius: 50%; background: #1d6b45; color: #fff; font-weight: 700; font-size: 9pt; display: grid; place-items: center; }
.box { border: 1px solid #e3e4e8; border-left: 4pt solid #1d6b45; border-radius: 6pt; padding: 8pt 11pt; margin: 8pt 0 10pt; break-inside: avoid; background: #fbfdfc; }
.box.gold { border-left-color: #e0a521; background: #fffcf3; }
.box.pink { border-left-color: #b5245f; background: #fff8fb; }
.box.grey { border-left-color: #2a2e35; background: #f7f7f8; }
.box > strong:first-child { display: block; margin-bottom: 2pt; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12pt; align-items: start; }
.grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10pt; align-items: start; }
.fig { margin: 6pt 0 10pt; break-inside: avoid; text-align: center; }
.fig img { max-width: 100%; border: 1px solid #e3e4e8; border-radius: 6pt; }
.fig.phone img { max-height: 92mm; }
.fig.sm img { max-height: 78mm; }
.fig.tall img { max-height: 120mm; }
.fig figcaption { font-size: 8.5pt; color: #5b6070; margin-top: 3pt; }
.ui { display: inline-block; padding: 0 5pt; border: 1px solid #cfd2d8; border-radius: 4pt; font-weight: 600; font-size: 9pt; background: #f1f2f4; white-space: nowrap; }
table { width: 100%; border-collapse: collapse; margin: 6pt 0 10pt; font-size: 9.4pt; break-inside: avoid; }
th, td { text-align: left; border-bottom: 1px solid #e3e4e8; padding: 5pt 6pt; vertical-align: top; }
th { background: #f1f2f4; font-weight: 700; }
.toc { columns: 2; column-gap: 18pt; font-size: 10pt; }
.toc li { break-inside: avoid; }
.pb { break-before: page; }
.small { font-size: 8.8pt; color: #5b6070; }
.foot { margin-top: 14pt; border-top: 1px solid #e3e4e8; padding-top: 6pt; font-size: 8pt; color: #5b6070; }
.tag { display: inline-block; font-size: 8pt; font-weight: 700; padding: 1pt 6pt; border-radius: 4pt; background: #e6f2ec; color: #1d6b45; }
"""
FONT = '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">'

def page(title, body):
    return f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title>{FONT}<style>{CSS}</style></head><body>{body}</body></html>'
def head(title, sub, qr_url=APP, qr_label='Open the app'):
    return f'<div class="head"><img src="{LOGO}" alt=""><div class="t">{title}<small>{sub}</small></div><div class="qr"><img src="{qr_svg(qr_url)}" alt="">{qr_label}</div></div>'
def fig(name, cap, cls=''):
    return f'<figure class="fig {cls}"><img src="{img(name)}" alt=""><figcaption>{cap}</figcaption></figure>'
def cover(title, sub, kind):
    return f'''<section class="cover"><div><div class="top"><img src="{LOGO}" alt=""><div class="brand">OKALYASHANU<small>Family Tree &amp; Family Network</small></div></div>
      <h1>{title}</h1><div class="band"></div><p class="sub">{sub}</p></div>
      <div class="bottom"><img src="{qr_svg(APP)}" alt=""><div><strong>Open the app</strong><br>Scan with your phone camera, or visit<br><a href="{APP}">{APP_SHORT}</a><br><span class="small">{kind} · All guides: {APP_SHORT}/guide</span></div></div></section>'''
FOOT = f'<p class="foot">Okalyashanu Family Tree · {APP_SHORT} · Guides and the Android app: {APP_SHORT}/guide · Questions? Use “Share family news with the admin” at the bottom of the app.</p>'

# ------------------------------------------------------------------ shared content blocks
SIGNIN_GOOGLE = '''<ol class="steps">
<li>Open the app and tap <span class="ui">Sign in</span> (top right).</li>
<li>Tap <span class="ui">Sign in with Google</span> and choose your Google (Gmail) account.</li>
<li>The app asks you to <strong>find yourself</strong>: type your name, choose it, and tap <span class="ui">This is me</span>. You can add a short message for the admin.</li>
<li>Wait for the admin to <strong>verify</strong> you. When that happens you will see “You are verified!”. You can now add your children, share your profile, chat and see events.</li></ol>'''
SIGNIN_NOGOOGLE = '''<ol class="steps">
<li>Open the app on <strong>your own</strong> phone, tablet or computer and tap <span class="ui">Sign in</span>.</li>
<li>Tick <span class="ui">I do not have a Google account</span>.</li>
<li>Type your <strong>full name</strong> and tap <span class="ui">Request access</span>.</li>
<li>Find your name in the tree, choose it and tap <span class="ui">This is me</span>.</li>
<li>The admin accepts you. From then on <strong>this device opens the app straight away</strong>: no password and no Google account needed.</li></ol>'''
NOGOOGLE_NOTES = '''<div class="box gold"><strong>Good to know</strong><ul>
<li><strong>Your device is your key.</strong> There is no password, so keep your phone locked with a PIN or fingerprint.</li>
<li><strong>Do not sign out</strong> unless you have to. If you sign out, clear the browser data or get a new phone, request access again in the same way and the admin will accept you again.</li>
<li>Calendar e-mail invitations need Google, but you still see every event in the app, can volunteer and can save it to your phone calendar.</li></ul></div>'''
HELPER_STEPS = '''<ol class="steps">
<li>The helper is a relative who is <strong>verified</strong> in the app and comfortable with phones.</li>
<li>The helper opens the relative’s name in the tree and taps <span class="ui">Help this person</span>, writing why (e.g. “My grandmother has no smartphone; I will add her children for her”).</li>
<li>The admin approves. The helper can now, <strong>on behalf of that relative</strong>: add and correct their children, add photos and fill in their profile.</li>
<li>The relative and the helper talk by <strong>phone call, WhatsApp or in person</strong>; the helper types the information into the app.</li></ol>'''

def build_pdf(name, body, title):
    src = TMP / f'{name}.html'
    src.write_text(page(title, body), encoding='utf-8')
    out = OUT / f'{name}.pdf'
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw',
                    '--virtual-time-budget=8000', f'--print-to-pdf={out}', src.resolve().as_uri()], check=True, capture_output=True)
    print('PDF', out.name, f'{out.stat().st_size // 1024} KB')

# ------------------------------------------------------------------ 1. Quick start (2 pages)
quick = head('Quick start', 'Okalyashanu Family Tree in 5 minutes') + f'''
<p>The Okalyashanu app is our <strong>family tree</strong> and <strong>family network</strong>: see how we are all related, add your children,
share your skills, find relatives who can help, chat, and organise family events. Open <a href="{APP}">{APP_SHORT}</a> on any phone or computer.</p>
<div class="grid2"><div>
<h2>1 · Sign in</h2>
<p><strong>With a Google (Gmail) account:</strong> tap <span class="ui">Sign in</span> → <span class="ui">Sign in with Google</span>.</p>
<p><strong>No Google account?</strong> Tap <span class="ui">Sign in</span>, tick <span class="ui">I do not have a Google account</span>, type your name and tap <span class="ui">Request access</span>. Your phone becomes your key: no password.</p>
<h2>2 · Find yourself</h2>
<p>Search your name, choose it and tap <span class="ui">This is me</span>. The admin checks and <strong>verifies</strong> you.</p>
<h2>3 · Use the app</h2>
<ul>
<li><strong>Overview</strong>: family numbers and charts, who is online.</li>
<li><strong>Family tree</strong>: drawn as a pearl millet plant. Tap a millet head to see that person’s children; drag to move; pinch or <span class="ui">+</span>/<span class="ui">−</span> to zoom.</li>
<li><strong>Add child</strong>: open your own name → <span class="ui">Add child</span>.</li>
<li><strong>My profile</strong>: your work, skills, business, and whether you can help.</li>
<li><strong>People</strong>: find a plumber, a teacher, a pharmacy, or someone looking for work.</li>
<li><strong>Chat</strong>: message relatives; a green dot means online.</li>
<li><strong>Events</strong>: weddings, funerals, gatherings, with a map and tasks to volunteer for.</li></ul>
</div><div>
{fig('phone-overview.png', 'The Overview on a phone', 'phone')}
{fig('phone-nogoogle.png', 'Signing in without a Google account', 'phone')}
</div></div>
<div class="pb"></div>
{head('Quick start', 'Help, installing, and staying safe')}
<div class="grid2"><div>
<h2>4 · Not good with phones?</h2>
<p>Ask a trusted relative who uses the app to be your <strong>helper</strong>. They press <span class="ui">Help this person</span> on your name and the admin approves.
Then you simply <strong>phone them</strong> with your news (new babies, names, corrections, a death in the family) and they put it in the app for you.</p>
<h2>5 · Install it like an app</h2>
<ul><li><strong>Android</strong>: download the app from <a href="{GUIDES}">{APP_SHORT}/guide</a>, or in Chrome tap ⋮ → <span class="ui">Install app</span>.</li>
<li><strong>iPhone / iPad</strong>: open in <strong>Safari</strong> → Share <span class="ui">⬆</span> → <span class="ui">Add to Home Screen</span>.</li>
<li><strong>Mac</strong>: Safari → File → <span class="ui">Add to Dock</span>.</li></ul>
<h2>6 · Family news & corrections</h2>
<p>Births, marriages, deaths or a wrong name? Open the person and tap <span class="ui">Share news about this person</span>, or use
<span class="ui">Share family news with the admin</span> at the bottom.</p>
<h2>7 · Easier to read</h2>
<p><span class="ui">A+</span> and <span class="ui">A−</span> change the text size; <span class="ui">◐</span> switches to high contrast.</p>
</div><div>
<div class="box"><strong>Who can do what?</strong>
<ul><li><strong>Everyone</strong> can look at the tree.</li>
<li><strong>Verified members</strong> add their own children, edit their profile, chat, see events and recommend people.</li>
<li><strong>Helpers</strong> do the same on behalf of a relative they were approved to help.</li>
<li><strong>Onkungulu Yezimo</strong>, relatives who know the family very well, can correct anyone’s details and record deaths.</li>
<li><strong>The admin</strong> verifies members and approves helpers and Onkungulu Yezimo.</li></ul></div>
<div class="box grey"><strong>Privacy</strong>Ages, phone numbers, work and chats are only visible to verified family members, never to the public. Share only what you are comfortable with.</div>
<div class="box gold"><strong>All guides &amp; the Android app</strong><a href="{GUIDES}">{APP_SHORT}/guide</a></div>
</div></div>{FOOT}'''

# ------------------------------------------------------------------ 2. Full guide
full = cover('The complete user guide', 'Everything family members need to know: signing in (with or without Google), the family tree, profiles and skills, chat, events, helping relatives who are not comfortable with technology, and Onkungulu Yezimo.', 'Complete guide') + f'''
<h2 style="margin-top:0">Contents</h2>
<ol class="toc">
<li>What the app is for</li><li>Opening and installing the app</li><li>Signing in with Google</li><li>Signing in without a Google account</li>
<li>Getting verified</li><li>The Overview: family at a glance</li><li>The family tree</li><li>A person’s card</li><li>Adding and correcting children</li>
<li>Photos</li><li>Your profile, skills and business</li><li>People &amp; skills: finding help</li><li>Who is online, and chat</li><li>Events, maps and volunteering</li>
<li>Sharing family news (births, deaths, corrections)</li><li>Helping a relative: helpers (proxies)</li><li>Onkungulu Yezimo</li><li>Making the app easier to read</li>
<li>Privacy and safety</li><li>Questions and problems</li></ol>

<h2>1 · What the app is for</h2>
<p>The Okalyashanu app keeps our <strong>family tree</strong> accurate and alive, and turns it into a <strong>family network</strong>. With it we can:</p>
<ul><li>see how every relative is connected, across all generations, and remember those who have passed away;</li>
<li>add new babies and correct names, so the tree stays accurate;</li>
<li>know who has which skills (plumber, builder, welder, nurse, engineer, pharmacist…), who has a business, who is looking for work and who is available to help;</li>
<li>chat with relatives directly, and see who is online;</li>
<li>announce weddings, baptisms, confirmations, funerals and gatherings, share the location and ask for helpers.</li></ul>
{fig('desktop-overview.png', 'The Overview on a computer: family numbers and charts at the top, the family tree below')}

<h2>2 · Opening and installing the app</h2>
<p>Open <a href="{APP}">{APP_SHORT}</a> in the browser of any phone, tablet or computer, or scan the QR code on the front page. You can install it so it opens like a normal app from your home screen:</p>
<table><tr><th style="width:24%">Device</th><th>How to install</th></tr>
<tr><td><strong>Android phone/tablet</strong></td><td>Download the Android app (APK) from <a href="{GUIDES}">{APP_SHORT}/guide</a> and install it. Or open the site in <strong>Chrome</strong> → ⋮ → <span class="ui">Install app</span> / <span class="ui">Add to Home screen</span>.</td></tr>
<tr><td><strong>iPhone / iPad</strong></td><td>Open the site in <strong>Safari</strong> → Share <span class="ui">⬆</span> → <span class="ui">Add to Home Screen</span> → <span class="ui">Add</span>.</td></tr>
<tr><td><strong>Mac</strong></td><td>Safari → File → <span class="ui">Add to Dock</span>. Or in Chrome: ⋮ → Cast, save and share → <span class="ui">Install page as app</span>.</td></tr>
<tr><td><strong>Windows</strong></td><td>Chrome or Edge: click the install icon in the address bar, or ⋮ → <span class="ui">Install</span>.</td></tr></table>
<p class="small">The separate guide <em>“Installing the app”</em> shows every step with pictures.</p>

<h2>3 · Signing in with Google</h2>
<p>Looking at the tree needs no sign-in. To add children, share your profile, chat or see events, sign in:</p>
{SIGNIN_GOOGLE}

<h2>4 · Signing in without a Google account</h2>
<p>Many relatives do not have a Google (Gmail) account. They can still join:</p>
<div class="grid2"><div>{SIGNIN_NOGOOGLE}{NOGOOGLE_NOTES}</div><div>{fig('phone-nogoogle.png', 'Tick “I do not have a Google account”, type your name, tap Request access', 'tall')}</div></div>

<h2>5 · Getting verified</h2>
<p>To protect the family’s information, the admin checks that each account really belongs to the person it claims to be. Until you are verified you can look at the tree but not change it.
While you wait, the yellow bar at the top says your request is waiting. If it takes long, ask the admin or a relative who knows the admin.</p>
<div class="box gold"><strong>Your name is not in the tree?</strong>Choose your <strong>parent</strong> instead and use <span class="ui">Share news about this person</span> to tell the admin “I am a child of … and I am missing”. Once you are added, you can claim your own name.</div>

<h2>6 · The Overview: family at a glance</h2>
<p>The first page shows the family in numbers. Members see more than the public:</p>
<ul><li><strong>Online now</strong>: relatives using the app right now. Tap one to chat.</li>
<li><strong>Number tiles</strong>: people in the tree, generations, those in loving memory, profiles shared, young people (15–35), unemployed, looking for work, available to help, with skills, businesses.</li>
<li><strong>Charts</strong>: people per generation, age groups, work status, skills, professions, help on offer, businesses and where the family lives.</li>
<li><strong>Tap a tile or a bar</strong> to see exactly who it is, e.g. tap “Welding” to list all welders.</li></ul>
<p class="small">The numbers only count what relatives share in their profiles, so the more people fill in their profile, the more useful the Overview becomes.</p>

<h2>7 · The family tree</h2>
<div class="grid2"><div>
<p>The tree is drawn as a <strong>pearl millet plant</strong>: the oldest ancestor is at the bottom by the soil, and each generation grows upward. Every <strong>millet head is a person</strong>, with a name card underneath.</p>
<ul><li><strong>Tap</strong> a millet head or name to open that person and show their children. A pink number shows how many children are folded away.</li>
<li><strong>Tap the same person again</strong>, or the small <span class="ui">−</span> beside them, to fold their branch away. Their card closes and the tree gets the whole space back.</li>
<li><strong>Drag</strong> to move around; <strong>pinch</strong> or use <span class="ui">+</span>/<span class="ui">−</span> to zoom.</li>
<li><span class="ui">⛶</span> fits the whole open tree on screen; the last button folds everything back to the first generations.</li>
<li>The row of names above the tree shows the <strong>lineage</strong> of the selected person; tap one to jump there.</li>
<li><strong>Outline</strong> (next to Tree) shows the same family as an indented list, easy for reading and for screen readers.</li>
<li><strong>Search</strong> (top) finds anyone by name.</li>
<li>Relatives who have passed away appear in <strong>grey</strong> with a dark card and a † sign.</li></ul>
</div><div>{fig('phone-tree.png', 'The family tree as a pearl millet plant', 'tall')}</div></div>
<div class="grid2">{fig('search.png', 'Search for any name')}{fig('memorial.png', 'Remembering relatives who have passed away')}</div>

<div class="grid2">{fig('split-computer.png', 'On a computer: the tree moves left, the person’s card floats on the right')}{fig('split-phone.png', 'On a phone: the tree above, the person below')}</div>

<h2>8 · A person’s card</h2>
<div class="grid2"><div>
<p>Tap a person in the tree to open their card, a <strong>separate block next to the tree</strong>: the tree moves to the left and the card floats on the right on a computer or a phone held sideways. On an upright phone it floats below the tree. Pull the card up to see all of it. From a list of names, the card opens in its own window. <strong>To close it</strong>, tap the ✕ in the corner, tap anywhere outside it, or pull it down on a phone (to the right when the phone is sideways). Tap a parent or child in the card to go to them; the arrow in the corner brings you back.</p>
<p>At the top are the things people do most: <span class="ui">Add child</span> (or <span class="ui">Sign in</span>, <span class="ui">This is me</span> or <span class="ui">Help this person</span>), <span class="ui">Show in tree</span>, <span class="ui">Share link</span> and <span class="ui">Print branch</span>. On phones, switch between <span class="ui">Family</span> and <span class="ui">Actions</span>. The card shows:</p>
<ul><li><strong>Lineage</strong>: parents, grandparents and so on, up to the first ancestor.</li>
<li><strong>Children</strong>: tap a child to go to them.</li>
<li><strong>In loving memory</strong>: date of death, burial date and place, for relatives who have passed away.</li>
<li><strong>Profile</strong>: age, where they live, work, skills, business and contact buttons (members only).</li>
<li><strong>Actions</strong>, in groups, depending on what you are allowed to do: <em>Family members</em> (<span class="ui">Arrange children by birth order</span>), <em>Details and photo</em> (<span class="ui">Edit name</span>, <span class="ui">Add photo</span>) and <em>Support and news</em> (<span class="ui">Help this person</span>, <span class="ui">Share news about this person</span>, <span class="ui">Recommend as Onkungulu Yezimo</span>).</li>
<li><strong>Share link</strong>: every person’s card has <span class="ui">Share link</span>. On a phone it opens the share menu (WhatsApp, SMS, email); on a computer it copies the link. Whoever opens the link lands in the family tree, unfolded straight to that person with their card open: handy for “this is where Grandma sits in the tree”.</li></ul>
</div><div>{fig('member-panel.png', 'A person’s card with the actions a member sees', 'tall')}</div></div>

<h2>9 · Adding and correcting children</h2>
<ol class="steps"><li>Find your own name (search, or Overview → your name) and open it.</li>
<li>Tap <span class="ui">Add child</span>, type the child’s full name, and optionally a note (e.g. year of birth). Tap <span class="ui">Add child</span>.</li>
<li>To correct a child’s name, tap the ✎ pencil next to the child, or open the child and tap <span class="ui">Edit name</span>.</li></ol>
<table><tr><th>Who</th><th>Can add / edit</th></tr>
<tr><td>Verified member</td><td>Their own name, their own children, their children’s photos and profiles.</td></tr>
<tr><td>Helper (proxy)</td><td>The same, for each relative the admin approved them to help.</td></tr>
<tr><td>Onkungulu Yezimo</td><td>Anyone: names, children, deaths and burials, profiles and photos.</td></tr>
<tr><td>Admin</td><td>Everything, including deleting people and approving members.</td></tr></table>
<p>If something is wrong somewhere else in the tree, use <span class="ui">Share news about this person</span> and the admin or an Onkungulu Yezimo will fix it.</p>

<h2>10 · Photos</h2>
<p>Open the person and tap <span class="ui">Add photo</span>. Choose a clear photo of the face; the app makes it square and small automatically.
Photos are visible <strong>only to verified family members</strong> and are stored privately. You can add photos for yourself and your children (helpers for the relatives they help).</p>

<h2>11 · Your profile, skills and business</h2>
<div class="grid2"><div>
<p>Your profile helps the family find each other when help is needed. Open the account menu (your name, top right) → <span class="ui">My profile &amp; skills</span>, or tap <span class="ui">Add profile</span> on your card. Fill in only what you are comfortable with:</p>
<ul><li><strong>About</strong>: year of birth, gender, where you live, a few words.</li>
<li><strong>Contact</strong>: phone, WhatsApp, e-mail (members only).</li>
<li><strong>Work &amp; education</strong>: work status, profession, job title, highest education, and whether you are <strong>looking for work</strong> and what kind.</li>
<li><strong>Skills</strong>: tick everything you can do (plumbing, building, welding, cooking, IT…) and add others.</li>
<li><strong>Helping the family</strong>: tick <em>I am available to help</em> and what with (household chores, transport, events, elder care…).</li>
<li><strong>Business</strong>: name, type (e.g. pharmacy, shop, salon), location and what you offer.</li></ul>
<p>Tap <span class="ui">Save profile</span>. You can change it any time.</p>
</div><div>{fig('profile-form-1.png', 'About you and contact details', 'tall')}{fig('profile-form-2.png', 'Tick your skills and what you can help with', 'tall')}</div></div>

<h2>12 · People &amp; skills: finding help</h2>
<p>The <strong>People</strong> tab lists every relative who shared a profile. Search for a name, skill, job, place or business, or use the filters: skill, profession, work status, age group, help offered, business type and place, plus quick buttons for <em>Looking for work</em>, <em>Available to help</em>, <em>Has a business</em> and <em>Has skills</em>.
Each card has buttons to <span class="ui">Chat</span>, <span class="ui">Call</span>, <span class="ui">WhatsApp</span> or <span class="ui">Email</span>. With <span class="ui">Invite these people to an event</span> you can invite exactly the people you found, for example all cooks for a wedding.</p>
{fig('people.png', 'Finding relatives by skill, work or the help they offer (example names)')}

<h2>13 · Who is online, and chat</h2>
<p>A <strong>green dot</strong> on someone’s picture means they have the app open now. Open <strong>Chat</strong> to see who is online, your conversations, and to search any verified member.
Tap a person, write your message and press <span class="ui">Send</span> (or Enter). Messages are private between the two of you. A number on the Chat tab shows unread conversations.</p>
{fig('chat.png', 'Chatting with a relative who is online (example names)')}

<h2>14 · Events, maps and volunteering</h2>
<div class="grid2"><div>
<p>Open <strong>Events</strong> to see upcoming weddings, baptisms, confirmations, funerals, birthdays and gatherings. To announce one, tap <span class="ui">New announcement</span>:</p>
<ol class="steps"><li>Choose the type, give it a title, date, time and place.</li>
<li><strong>Map location</strong>: paste a Google Maps link, or stand at the place and tap <span class="ui">Use my location</span>.</li>
<li><strong>Tasks</strong>: one per line with how many helpers, e.g. “Cooking – 6”, “Setting up tents – 4”.</li>
<li>Choose <strong>whole family</strong> or <strong>selected members</strong> (you can select by skill or “available to help”).</li>
<li>Optionally send Google Calendar invitations, then tap <span class="ui">Publish announcement</span>.</li></ol>
<p>On each event, relatives can open <span class="ui">Map &amp; directions</span>, add it to their calendar, and tap <span class="ui">I’ll help</span> on a task. Everyone sees who volunteered and how many are still needed.</p>
</div><div>{fig('event-form.png', 'Adding a map location and tasks to an event', 'tall')}</div></div>

<h2>15 · Sharing family news (births, deaths, corrections)</h2>
<p>New baby, marriage, a death in the family, a wrong name or a missing person? Open the person concerned and tap <span class="ui">Share news about this person</span>, or tap
<span class="ui">Share family news with the admin</span> at the bottom of any page. Write what happened with as many details as you know (names, dates, places). The admin or an Onkungulu Yezimo updates the tree. You can follow your messages at the bottom of the Events page.</p>
<div class="box grey"><strong>When someone passes away</strong>Share the news with the date of death, burial date and burial place. The admin or an Onkungulu Yezimo marks them as passed away; their card then shows <em>In loving memory</em> with a candle, and the tree shows them in grey with a †.</div>

<h2>16 · Helping a relative: helpers (proxies)</h2>
<p>Not everyone has a smartphone or is comfortable with apps, but <strong>everyone should be in the tree and able to contribute</strong>. A <strong>helper</strong> is a verified relative who does the work in the app on behalf of someone else.</p>
{HELPER_STEPS}
<div class="box gold"><strong>The relative who needs help can simply say</strong>“Please be my helper on the Okalyashanu app and add my children for me.” Ask a son, daughter, niece, nephew or grandchild who already uses the app.</div>
<p>See the separate guide <em>“Helping relatives”</em> for a phone-call checklist of what to ask and how to enter it.</p>

<h2>17 · Onkungulu Yezimo</h2>
<p><strong>Onkungulu Yezimo</strong> are relatives who <strong>know the family very well</strong>: the branches, the names, who married whom, who passed away. Once approved by the admin, they can add and correct any person, children, deaths and burials, profiles and photos, so that the tree is accurate. Young relatives may help them use the app.</p>
<ol class="steps"><li>Open the name of a relative you think knows the family very well.</li>
<li>Tap <span class="ui">Recommend as Onkungulu Yezimo</span> and write why.</li>
<li>The admin reviews the recommendations and approves. Approved Onkungulu Yezimo carry a gold label on their card.</li></ol>
<p class="small">The person must have a verified account (with or without Google) before the admin can approve them. Only the admin can delete people, verify members and approve roles.</p>

<h2>18 · Making the app easier to read</h2>
<div class="grid2"><div><ul><li><span class="ui">A+</span> / <span class="ui">A−</span> make all text larger or smaller.</li>
<li><span class="ui">◐</span> switches to <strong>high contrast</strong>: black background with white and yellow text.</li>
<li>Everything works with the phone’s own zoom, large-text setting and screen reader. The <strong>Outline</strong> view is easiest for screen readers.</li></ul></div>
<div>{fig('contrast.png', 'High-contrast mode with larger text')}</div></div>

<h2>19 · Privacy and safety</h2>
<ul><li>Anyone with the link can see <strong>names in the tree</strong>. Everything else (ages, phone numbers, work, photos, chats, events) is visible <strong>only to verified family members</strong>.</li>
<li>Chats are private between the two people. Never share bank details, PINs or passwords in the app.</li>
<li>Share profile details only if you are comfortable; you can remove them any time.</li>
<li>When you help a relative, enter only what <strong>they</strong> agreed to share.</li>
<li>If you signed in without Google, keep your phone locked.</li></ul>

<h2>20 · Questions and problems</h2>
<table><tr><th style="width:38%">Problem</th><th>What to do</th></tr>
<tr><td>I can see the tree but cannot add children.</td><td>You are not verified yet. Find your name, tap <span class="ui">This is me</span> and wait for the admin.</td></tr>
<tr><td>My name is not in the tree.</td><td>Open your parent and use <span class="ui">Share news about this person</span>.</td></tr>
<tr><td>Google sign-in does not open.</td><td>Allow pop-ups, or open the app in Chrome/Safari (not inside WhatsApp or Facebook): tap ⋮ → “Open in browser”.</td></tr>
<tr><td>I got a new phone and have no Google account.</td><td>Sign in again with “I do not have a Google account”, choose your name, and the admin will accept you again.</td></tr>
<tr><td>The page looks old or keeps “Loading the family…”.</td><td>Pull down to refresh, or close and reopen the app.</td></tr>
<tr><td>Someone’s details are wrong.</td><td>Use <span class="ui">Share news about this person</span>. Onkungulu Yezimo or the admin will correct it.</td></tr>
<tr><td>I cannot see the Chat or People pages.</td><td>These are for verified members. Sign in and get verified first.</td></tr></table>
{FOOT}'''

# ------------------------------------------------------------------ 3. Sign in without Google (1 page)
nogoogle = head('Signing in without a Google account', 'For relatives who do not have Gmail / Google') + f'''
<div class="grid2"><div>
<p>You do <strong>not</strong> need a Google account to join the Okalyashanu app. Your own phone (or tablet or computer) becomes your key.</p>
{SIGNIN_NOGOOGLE}
<h3>What happens next</h3>
<p>The admin sees your request (“No Google account”) together with the name you chose in the tree, and accepts it. The app then opens straight in on that device every time.</p>
{NOGOOGLE_NOTES}
</div><div>{fig('phone-signin.png', 'Tap Sign in', 'sm')}{fig('phone-nogoogle.png', 'Tick the box, type your name, Request access', 'sm')}<div class="box"><strong>Do not have a smartphone at all?</strong>Ask a relative who uses the app to be your <strong>helper</strong>. You tell them your news by phone and they enter it for you. See the guide “Helping relatives”.</div>
</div></div>{FOOT}'''

# ------------------------------------------------------------------ 4. Helping relatives (proxy), 2 pages
helpers = head('Helping relatives', 'Helpers (proxies) for family members who are not comfortable with technology') + f'''
<p>Every Okalyashanu family member should be in the tree and able to share news, even without a smartphone. A <strong>helper</strong> is a verified relative,
comfortable with phones, who does the work in the app <strong>on behalf of</strong> someone else. The relative shares the information by phone call, WhatsApp voice note or in person, and the helper enters it.</p>
<div class="grid2"><div>
<h2>For the relative who needs help</h2>
<ol class="steps"><li>Choose someone you trust who already uses the app: a child, grandchild, niece or nephew.</li>
<li>Ask them: <em>“Please be my helper on the Okalyashanu app.”</em></li>
<li>Tell them your news by phone whenever something changes: new babies, names, marriages, corrections, or a death in the family.</li></ol>
<h2>For the helper</h2>
{HELPER_STEPS}

</div><div>{fig('member-panel.png', '“Help this person” on the relative’s card', 'sm')}<div class="box gold"><strong>What you can do after approval</strong><ul><li>Add and correct their children.</li><li>Add photos of them and their children.</li><li>Fill in their profile: skills, work, whether they can help, contact details.</li><li>Share news about them with the admin.</li></ul>
Your account menu then shows <em>“Helping: [name]”</em> to jump straight to them.</div></div></div>
<div class="pb"></div>
{head('Helping relatives', 'Phone-call checklist')}
<h2>Phone-call checklist</h2>
<p>When you call the relative you help, go through these questions. Write the answers down, then enter them in the app.</p>
<table><tr><th style="width:32%">Ask about</th><th>Questions</th><th style="width:30%">Where it goes in the app</th></tr>
<tr><td><strong>Children</strong></td><td>Full names of all their children, in order of birth? Any that are missing or misspelled?</td><td>Their card → <span class="ui">Add child</span> / ✎ edit</td></tr>
<tr><td><strong>Grandchildren</strong></td><td>Children of each child (ask whether that child can add them themselves).</td><td>The child’s card → <span class="ui">Add child</span></td></tr>
<tr><td><strong>Births &amp; marriages</strong></td><td>Any new babies or weddings? Names and dates?</td><td><span class="ui">Add child</span>, or <span class="ui">Share news</span></td></tr>
<tr><td><strong>Deaths</strong></td><td>Has anyone passed away? Date of death, burial date and place?</td><td><span class="ui">Share news about this person</span> (admin / Onkungulu Yezimo record it)</td></tr>
<tr><td><strong>Profile</strong></td><td>Where do you live? What work do you do? Skills? Can you help others, and with what? Any business? May we share your phone number with the family?</td><td><span class="ui">Add profile</span> on their card</td></tr>
<tr><td><strong>Photo</strong></td><td>May I take or use a photo of you?</td><td><span class="ui">Add photo</span></td></tr>
<tr><td><strong>Events</strong></td><td>Any upcoming family event? Do you need helpers?</td><td><span class="ui">Events</span> → <span class="ui">New announcement</span></td></tr></table>
<div class="grid2"><div class="box grey"><strong>Good practice</strong><ul><li>Read the details back to them before saving.</li><li>Enter only what they agreed to share.</li><li>Tell them when it is done, and show them on your phone when you visit.</li></ul></div>
<div class="box"><strong>Who checks?</strong>The admin approves every helper. Onkungulu Yezimo, the relatives who know the family best, can double-check and correct details so the tree stays accurate.</div></div>{FOOT}'''

# ------------------------------------------------------------------ 5. Installing the app
install = head('Installing the app', 'Android · iPhone · iPad · Mac · Windows', APK, 'Android app') + f'''
<p>The Okalyashanu app works in any browser at <a href="{APP}">{APP_SHORT}</a>. Installing it puts an icon on your home screen so it opens like a normal app, full screen.</p>
<div class="grid2"><div>
<h2>Android: download the app</h2>
<ol class="steps"><li>On your Android phone, open <a href="{GUIDES}">{APP_SHORT}/guide</a> (or scan the QR code above) and tap <strong>Download for Android</strong>.</li>
<li>When the download finishes, tap the file <em>okalyashanu-family-tree.apk</em>.</li>
<li>If Android says the browser is not allowed to install apps, tap <span class="ui">Settings</span>, switch on <span class="ui">Allow from this source</span>, and go back.</li>
<li>Tap <span class="ui">Install</span>, then <span class="ui">Open</span>. If Play Protect warns about an unknown app, tap <span class="ui">More details</span> → <span class="ui">Install anyway</span>: the app is ours and not from the Play Store.</li></ol>
<p class="small">The Android app uses Chrome inside, so Google sign-in works. Keep Google Chrome installed and up to date.</p>
<h2>Android: without downloading</h2>
<p>Open the site in <strong>Chrome</strong> → ⋮ (top right) → <span class="ui">Install app</span> or <span class="ui">Add to Home screen</span> → <span class="ui">Install</span>.</p>
</div><div>
<h2>iPhone and iPad</h2>
<ol class="steps"><li>Open <a href="{APP}">{APP_SHORT}</a> in <strong>Safari</strong> (on iOS 16.4 and newer Chrome also works).</li>
<li>Tap the <strong>Share</strong> button <span class="ui">⬆</span> (bottom of the screen on iPhone, top on iPad).</li>
<li>Scroll down and tap <span class="ui">Add to Home Screen</span>.</li>
<li>Keep the name “Okalyashanu” and tap <span class="ui">Add</span>. The millet icon appears on your home screen.</li></ol>
<h2>Mac</h2>
<ul><li><strong>Safari</strong> (macOS Sonoma or newer): open the site → menu <span class="ui">File</span> → <span class="ui">Add to Dock</span> → <span class="ui">Add</span>. It opens from the Dock and Launchpad.</li>
<li><strong>Chrome</strong>: ⋮ → <span class="ui">Cast, save and share</span> → <span class="ui">Install page as app</span>.</li></ul>
<h2>Windows computer</h2>
<p>In <strong>Chrome</strong> or <strong>Edge</strong>, click the install icon at the right of the address bar (a screen with an arrow), or ⋮ / … → <span class="ui">Apps</span> → <span class="ui">Install</span>.</p>
<div class="box"><strong>After installing</strong>Open the app and sign in (with Google, or tick “I do not have a Google account”). See the Quick start guide.</div>
</div></div>{FOOT}'''

# ------------------------------------------------------------------ 6. For the admin and Onkungulu Yezimo
admin = head('For the admin and Onkungulu Yezimo', 'Keeping the family information accurate') + f'''
<div class="grid2"><div>
<h2>The admin desk</h2>
<p>The admin sees an <strong>Admin</strong> tab with a red number when something is waiting:</p>
<ul><li><strong>Requests</strong>: “This is me” requests (with or without Google), each with the name chosen in the tree, and offers to help relatives (helpers). Check that the person is who they say, then <span class="ui">Verify</span> / <span class="ui">Approve</span>, or <span class="ui">Reject</span>.</li>
<li><strong>Family news</strong>: births, marriages, deaths and corrections shared by relatives. Make the change in the tree, then <span class="ui">Mark done</span>.</li>
<li><strong>Onkungulu Yezimo</strong>: recommendations from relatives, with how many people recommended each person and why. <span class="ui">Approve</span> (the person must be verified first) or <span class="ui">Decline</span>. Current Onkungulu Yezimo are listed with <span class="ui">Remove role</span>.</li>
<li><strong>Members</strong>: everyone verified, who they help, and <span class="ui">Remove access</span>.</li></ul>
<p>On any person’s card the admin can also <span class="ui">Link Google account</span>, <span class="ui">Make Onkungulu Yezimo</span> directly, and <span class="ui">Delete</span>.</p>
<div class="box pink"><strong>Checking identity</strong>For requests without Google there is no e-mail address, so confirm by phone or in person (“did you just request access?”) before verifying.</div>
</div><div>
<h2>Onkungulu Yezimo</h2>
<p>Approved Onkungulu Yezimo can, for <strong>anyone</strong> in the tree:</p>
<ul><li>add children and correct names (<span class="ui">Add child</span>, <span class="ui">Edit details</span>);</li>
<li>record a death: <span class="ui">Edit details</span> → tick <em>This person has passed away</em> → date of death, burial date and place;</li>
<li>fill in or correct profiles and add photos.</li></ul>
<p>They cannot delete people, verify members or approve roles; those stay with the admin.</p>
<h3>Working with a young helper</h3>
<p>An Onkungulu Yezimo who is not comfortable with phones can sit with a young relative who handles the phone while the elder tells them what to enter, using the elder’s own signed-in device.</p>
<table><tr><th>Role</th><th>Approved by</th><th>Can edit</th></tr>
<tr><td>Member</td><td>Admin</td><td>Self, own children</td></tr>
<tr><td>Helper</td><td>Admin</td><td>Relatives they help</td></tr>
<tr><td>Onkungulu Yezimo</td><td>Admin, after recommendations</td><td>Everyone (no deleting)</td></tr>
<tr><td>Admin</td><td>–</td><td>Everything</td></tr></table>
</div></div>{FOOT}'''

# ------------------------------------------------------------------ build PDFs
for name, body, title in [('01-Quick-Start', quick, 'Okalyashanu: Quick start'), ('02-Complete-User-Guide', full, 'Okalyashanu: Complete user guide'),
                          ('03-Sign-in-without-Google', nogoogle, 'Okalyashanu: Sign in without Google'), ('04-Helping-Relatives', helpers, 'Okalyashanu: Helping relatives'),
                          ('05-Installing-the-App', install, 'Okalyashanu: Installing the app'), ('06-Admin-and-Onkungulu-Yezimo', admin, 'Okalyashanu: Admin and Onkungulu Yezimo')]:
    build_pdf(name, body, title)

# ------------------------------------------------------------------ QR card (Tetris style)
card = f'''<!DOCTYPE html><html><head><meta charset="utf-8">{FONT}<style>
html,body{{margin:0;width:1080px;height:1418px;background:#fff;font-family:Inter,sans-serif}}
.c{{display:flex;flex-direction:column;align-items:center;padding-top:70px}}
.c img.l{{width:250px;height:250px}} .b{{font-weight:800;letter-spacing:.22em;color:#16181d;font-size:30px;margin-top:6px}}
h1{{font-size:66px;margin:46px 0 56px;color:#1f1f1f;letter-spacing:-.01em}}
.q{{width:600px;height:600px}} .s{{font-size:36px;color:#6b6b6b;margin-top:64px}} .u{{font-size:44px;color:#1d6b45;font-weight:800;margin-top:14px}}
</style></head><body><div class="c"><img class="l" src="{LOGO}"><div class="b">OKALYASHANU</div><h1>Open the Family Tree</h1>
<img class="q" src="{qr_svg(APP)}"><div class="s">Scan with your phone camera, or visit</div><div class="u">{APP_SHORT}</div></div></body></html>'''
(TMP / 'qr-card.html').write_text(card, encoding='utf-8')
subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1080,1418', '--virtual-time-budget=6000',
                f'--screenshot={OUT / "okalyashanu-qr-card.png"}', (TMP / 'qr-card.html').resolve().as_uri()], check=True, capture_output=True)
segno.make(APP, error='m').save(str(OUT / 'okalyashanu-qr.png'), scale=20, border=2, dark='#16181d')
segno.make(APK, error='m').save(str(OUT / 'okalyashanu-android-qr.png'), scale=20, border=2, dark='#16181d')
print('QR card done')

# ------------------------------------------------------------------ Explainer cards (PNG, 1080x1350, for WhatsApp groups)
CARD_CSS = """html,body{margin:0;width:1080px;height:1350px;background:#fff;font-family:Inter,sans-serif;color:#16181d;overflow:hidden}
.k{position:relative;height:1350px;display:flex;flex-direction:column}
.top{display:flex;align-items:center;gap:20px;padding:56px 70px 0}.top img{width:92px;height:92px}
.brand{font-weight:800;letter-spacing:.2em;font-size:26px}.brand small{display:block;letter-spacing:.02em;font-weight:500;color:#5b6070;font-size:22px;margin-top:4px}
h1{font-size:76px;line-height:1.02;letter-spacing:-.03em;margin:44px 70px 16px;font-weight:800}h1 em{font-style:normal;color:#1d6b45}
.lead{font-size:31px;line-height:1.4;color:#3d4250;margin:0 70px 34px}
.rows{margin:0 70px;display:flex;flex-direction:column;gap:20px}
.r{display:flex;gap:24px;align-items:center}.ic{flex:none;width:84px;height:84px;border-radius:24px;display:grid;place-items:center;font-size:44px;background:#f1f8f3}
.r>div>b{display:block;font-size:33px;letter-spacing:-.01em}.r span{font-size:26px;color:#5b6070;line-height:1.35}
.foot{margin-top:auto;background:#1d6b45;color:#fff;display:flex;align-items:center;gap:30px;padding:34px 70px}
.foot .q{width:150px;height:150px;background:#fff;padding:10px;border-radius:14px;flex:none}
.foot b{font-size:34px;display:block}.foot span{font-size:25px;opacity:.9;line-height:1.4;display:block;margin-top:6px}.foot u{text-decoration:none;font-weight:700;color:#ffe08a}
.story{margin:0 70px;background:#fbf6e9;border:2px solid #f0dfae;border-radius:28px;padding:26px 34px;font-size:28px;line-height:1.42}
.story .tag{display:inline-block;background:#e0a521;color:#fff;font-weight:700;font-size:20px;letter-spacing:.08em;padding:6px 14px;border-radius:99px;margin-bottom:12px}
.grid{margin:30px 70px 0;display:grid;grid-template-columns:1fr 1fr;gap:18px}
.g{border:2px solid #e3e4e8;border-radius:24px;padding:18px 24px}.g>b{display:block;font-size:28px;margin:0 0 4px}.g span{font-size:23px;color:#5b6070;line-height:1.35}
.steps{margin:10px 70px 0;display:flex;flex-direction:column;gap:34px}
.s{display:flex;gap:24px;align-items:flex-start}.n{flex:none;width:70px;height:70px;border-radius:50%;background:#1d6b45;color:#fff;font-weight:800;font-size:36px;display:grid;place-items:center}
.s>div>b{display:block;font-size:34px;margin-top:4px}.s span{font-size:26px;color:#5b6070;line-height:1.38}
.note{margin:44px 70px 0;display:grid;grid-template-columns:1fr 1fr;gap:18px}.note div{background:#f4f5f7;border-radius:22px;padding:20px 24px;font-size:23px;line-height:1.38;color:#3d4250}.note b{color:#16181d;font-size:25px}"""
def card_top(sub='Family Tree · Family Network'):
    return f'<div class="top"><img src="{LOGO}"><div class="brand">OKALYASHANU<small>{sub}</small></div></div>'
def card_foot(title='Join the family network', line=None):
    line = line or f'Open <u>{APP_SHORT}</u> or scan the code.<br>Profiles are seen only by verified family members.'
    return f'<div class="foot"><img class="q" src="{qr_svg(APP)}"><div><b>{title}</b><span>{line}</span></div></div>'
CARDS = {
 'card-1-what-is-okalyashanu': f'''{card_top()}
<h1>More than a family tree.<br><em>Our family network.</em></h1>
<p class="lead">One place where relatives know each other, find each other, and help each other.</p>
<div class="rows">
<div class="r"><div class="ic">🌳</div><div><b>Who is who</b><span>The whole family, 9 generations, and how we are related.</span></div></div>
<div class="r"><div class="ic">🛠️</div><div><b>Who can do what</b><span>Skills and professions: plumber, nurse, builder, teacher, mechanic…</span></div></div>
<div class="r"><div class="ic">💼</div><div><b>Work in the family</b><span>Relatives looking for work meet relatives with businesses and jobs.</span></div></div>
<div class="r"><div class="ic">🤝</div><div><b>Help each other</b><span>Childcare, transport, repairs, tutoring: as a favour or for an agreed fee.</span></div></div>
<div class="r"><div class="ic">💬</div><div><b>Stay connected</b><span>Chat, weddings, funerals and gatherings, with tasks to volunteer for.</span></div></div>
</div>{card_foot()}''',
 'card-2-family-helping-family': f'''{card_top()}
<h1>Family helping <em>family.</em></h1>
<div class="story"><span class="tag">FOR EXAMPLE</span><br>👩‍👧 A mother works full time and needs someone to look after her small children.<br>
🧑‍🎓 A cousin is on holiday or <b>looking for work</b>, and listed <b>“available to help: childcare”</b>.<br>
📞 She finds him in the app, calls him, and they agree a fee.<br>
<b style="color:#1d6b45">She gets help she trusts. He earns money. The money stays in the family.</b></div>
<div class="grid">
<div class="g"><b>🔎 Need help?</b><span>Search <i>People</i> for a skill, or “available to help”.</span></div>
<div class="g"><b>🙋 Looking for work?</b><span>Tick “Looking for work” in your profile.</span></div>
<div class="g"><b>🏪 Own a business?</b><span>List it, and give family the first chance.</span></div>
<div class="g"><b>🧰 Have a skill?</b><span>Add it, so relatives know to call you.</span></div>
</div>{card_foot('Add your profile & skills today')}''',
 'card-3-how-to-join': f'''{card_top()}
<h1>Join in<br><em>3 simple steps.</em></h1>
<div class="steps">
<div class="s"><div class="n">1</div><div><b>Open the app</b><span>Scan the code below or open {APP_SHORT}</span></div></div>
<div class="s"><div class="n">2</div><div><b>Sign in</b><span>With Google, or tick <b>“I do not have a Google account”</b>: no password needed.</span></div></div>
<div class="s"><div class="n">3</div><div><b>Find your name → “This is me”</b><span>The admin verifies you. Then add your children, your skills and your work.</span></div></div>
</div>
<div class="note"><div><b>📱 Install it</b><br>Android: download the app from the guides page. iPhone/iPad: Safari → Share → <i>Add to Home Screen</i>.</div>
<div><b>👵 Not good with phones?</b><br>Ask a relative to be your <b>helper</b>. Just phone them, and they update the app for you.</div></div>
{card_foot('Guides & Android app', f'<u>{APP_SHORT}/guide</u><br>Step-by-step guides and ready WhatsApp messages.')}''',
}
for name, body in CARDS.items():
    (TMP / f'{name}.html').write_text(f'<!DOCTYPE html><html><head><meta charset="utf-8">{FONT}<style>{CARD_CSS}</style></head><body><div class="k">{body}</div></body></html>', encoding='utf-8')
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1080,1350', '--virtual-time-budget=6000',
                    f'--screenshot={OUT / (name + ".png")}', (TMP / f'{name}.html').resolve().as_uri()], check=True, capture_output=True)
print('explainer cards done')

# ------------------------------------------------------------------ WhatsApp messages (copy & paste)
MESSAGES = [
 ('Invitation to the whole family', f'''🌾 *Okalyashanu Family Tree* 🌾

Dear family, we now have our own family app! 👨‍👩‍👧‍👦
• See the whole family tree, all 9 generations
• Add your children and grandchildren
• Find relatives with skills (plumber, builder, nurse, teacher…)
• Chat with relatives and see family events

👉 Open: {APP}
📘 Guides & Android app: {GUIDES}

Sign in with Google, or tick *"I do not have a Google account"*. Then find your name and tap *This is me*.'''),
 ('How to sign in (with Google)', f'''🔑 *How to join the Okalyashanu app*

1️⃣ Open {APP}
2️⃣ Tap *Sign in* → *Sign in with Google*
3️⃣ Type your name, choose it and tap *This is me*
4️⃣ Wait for the admin to verify you ✅

Then you can add your children, share your profile, chat and see events.'''),
 ('No Google account? No problem', f'''📱 *No Google / Gmail account? You can still join!*

1️⃣ Open {APP} on *your own phone*
2️⃣ Tap *Sign in*
3️⃣ Tick ☑️ *I do not have a Google account*
4️⃣ Type your full name → *Request access*
5️⃣ Find your name in the tree → *This is me*

The admin accepts you, and from then on your phone opens the app straight away: *no password needed*. 🔒 Keep your phone locked, and don't sign out.'''),
 ('Not comfortable with phones? Ask a helper', f'''🤝 *Everyone counts in the Okalyashanu family tree*

If you (or your parents or grandparents) are not comfortable with smartphones, ask a relative who uses the app to be your *helper*.

👉 The helper opens your name in the app and taps *Help this person*. The admin approves.
📞 Then just *phone your helper* with your news: new babies, names, marriages, corrections or a death in the family. They enter it for you.

Helpers: see the phone-call checklist in the guide 👉 {GUIDES}'''),
 ('Install on Android', f'''🤖 *Install the Okalyashanu app on Android*

1️⃣ Open {GUIDES}
2️⃣ Tap *Download for Android*
3️⃣ Open the downloaded file and tap *Install*
   (If asked, allow your browser to install apps → *Allow from this source*; if Play Protect warns, tap *More details → Install anyway*. It is our own family app.)

Or in Chrome: open {APP} → ⋮ → *Install app*.'''),
 ('Install on iPhone, iPad or Mac', f'''🍎 *Okalyashanu app on iPhone / iPad*

1️⃣ Open {APP} in *Safari*
2️⃣ Tap Share ⬆️ (the square with the arrow)
3️⃣ Tap *Add to Home Screen* → *Add*

💻 *Mac:* open it in Safari → File → *Add to Dock*.'''),
 ('Please share your profile and skills', f'''🛠️ *Help the family find each other!*

Please fill in your profile on the Okalyashanu app:
• Where you live
• Your work, profession and skills (plumber, welder, nurse, engineer, pharmacist…)
• Your business, if you have one
• Whether you are *looking for work* or *available to help* others

Open {APP} → your name (top right) → *My profile & skills*.
🔒 Only verified family members can see it.'''),
 ('Family event: volunteer for tasks', f'''📅 *Family events on the Okalyashanu app*

Weddings, funerals, baptisms and gatherings are now announced in the app, with the *map location* 📍 and *tasks* where helpers are needed (cooking, tents, transport…).

👉 Open {APP} → *Events* → tap *I'll help* on a task.
Everyone can see how many helpers are still needed.'''),
 ('Recommend an Onkungulu Yezimo', f'''🌳 *Onkungulu Yezimo: those who know the family best*

Do you know a relative who knows our family very well: the branches, names, marriages and those who passed away?

Recommend them as *Onkungulu Yezimo*: open their name in the app → *Recommend as Onkungulu Yezimo* → write why.
Once the admin approves, they can correct names, children and deaths so our tree is accurate. Young relatives can help them use the app. 🙏'''),
 ('Share family news / report a death', f'''📰 *Family news & corrections*

New baby 👶, wedding 💍, a death in the family 🕯️, a wrong or missing name?

Open the person in the app → *Share news about this person*, or use *Share family news with the admin* at the bottom of the app. Include names, dates and places.

👉 {APP}'''),
 ('Short reminder', f'''🌾 Okalyashanu Family Tree: {APP}
Guides & Android app: {GUIDES}'''),
]
md = ['# Okalyashanu Family Tree: WhatsApp messages', '',
      f'Ready-to-send messages to share the app with the family. Copy a message (between the lines) and paste it into WhatsApp. On the web with copy buttons: {APP}/guide/whatsapp.html', '']
for t, m in MESSAGES:
    md += ['---', '', f'## {t}', '', '```text', m, '```', '']
(OUT / 'WhatsApp-messages.md').write_text('\n'.join(md), encoding='utf-8')
(OUT / 'WhatsApp-messages.txt').write_text('\n\n------------------------------\n\n'.join(f'[{t}]\n\n{m}' for t, m in MESSAGES), encoding='utf-8')

PAGE_CSS = """*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;font:16px/1.55 Inter,system-ui,sans-serif;color:#16181d;background:#f7f7f5}
main{max-width:900px;margin:0 auto;padding:24px 16px 60px}
header{display:flex;align-items:center;gap:12px;margin-bottom:8px}header img{width:52px;height:52px}
h1{font-size:1.6rem;margin:0}h1 small{display:block;font-size:.85rem;color:#5b6070;font-weight:500}
h2{font-size:1.15rem;margin:28px 0 10px}a{color:#1d6b45;font-weight:600}
.card{background:#fff;border:1px solid #e3e4e8;border-radius:14px;padding:16px;margin:10px 0;display:flex;gap:14px;align-items:center;flex-wrap:wrap}
.card .t{flex:1 1 220px;min-width:0}.card b{display:block}.card span{color:#5b6070;font-size:.9rem}
.btn{display:inline-flex;align-items:center;gap:6px;padding:10px 16px;border-radius:9px;background:#1d6b45;color:#fff;text-decoration:none;font-weight:600;border:0;cursor:pointer;font:inherit;font-weight:600}
.btn.ghost{background:#fff;color:#16181d;border:1px solid #d6d8dd}
.big{background:#1d6b45;color:#fff;border-radius:16px;padding:18px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}.big a{color:#fff}
.big .btn{background:#fff;color:#1d6b45}.qr{width:120px;height:120px;background:#fff;border-radius:10px;padding:6px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:8px 0 10px;background:#f1f8f3;border-radius:10px;padding:12px;border:1px solid #d4e9dc}
.msg{background:#fff;border:1px solid #e3e4e8;border-radius:14px;padding:14px 16px;margin:12px 0}.msg h3{margin:0;font-size:1rem}
.row{display:flex;gap:8px;flex-wrap:wrap}"""
def qr_png_data(url):
    import io as _io
    b = _io.BytesIO(); segno.make(url, error='m').save(b, kind='png', scale=8, border=1, dark='#16181d'); return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()
DOCS = [('01-Quick-Start.pdf', 'Quick start', '2 pages: sign in, find yourself, the main features'),
        ('02-Complete-User-Guide.pdf', 'Complete user guide', '11 pages: every feature, step by step, with pictures'),
        ('03-Sign-in-without-Google.pdf', 'Sign in without a Google account', '1 page: for relatives without Gmail'),
        ('04-Helping-Relatives.pdf', 'Helping relatives (helpers / proxies)', '2 pages: for those not comfortable with phones, with a phone-call checklist'),
        ('05-Installing-the-App.pdf', 'Installing the app', '1 page: Android, iPhone, iPad, Mac and Windows'),
        ('06-Admin-and-Onkungulu-Yezimo.pdf', 'For the admin and Onkungulu Yezimo', '1 page: verifying members, approving roles, keeping details accurate')]
cards = ''.join(f'<div class="card"><div class="t"><b>{t}</b><span>{d}</span></div><a class="btn" href="{f}" download>Download PDF</a><a class="btn ghost" href="{f}" target="_blank">Open</a></div>' for f, t, d in DOCS)
index = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Okalyashanu: guides and downloads</title>
<link rel="icon" href="../icons/favicon-32.png">{FONT}<style>{PAGE_CSS}</style></head><body><main>
<header><img src="../icons/icon-192.png" alt=""><h1>Guides &amp; downloads<small>Okalyashanu Family Tree</small></h1></header>
<p><a href="../">← Back to the app</a></p>
<div class="big"><img class="qr" src="{qr_png_data(APK)}" alt="QR code for the Android app"><div style="flex:1 1 200px;min-width:0"><b style="font-size:1.2rem">Android app</b><br>Download and install on your Android phone or tablet. On iPhone, iPad or Mac, see “Installing the app” below.</div>
<a class="btn" href="{APK}">Download for Android</a></div>
<h2>User guides (PDF)</h2>{cards}
{videos.SECTION}
<h2>Picture cards for WhatsApp groups</h2><p style="margin:0 0 8px;color:#5b6070">Tap a card, then save or share it. Members can also make a live <b>Family at a glance</b> picture anytime: Overview → <i>Share as picture</i>.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px">{''.join(f'<a href="{n}.png" download style="display:block;text-decoration:none;color:inherit"><img src="{n}.png" alt="{t}" style="width:100%;border-radius:12px;border:1px solid #e3e4e8"><span style="font-size:.9rem">{t}</span></a>' for n, t in [('card-1-what-is-okalyashanu','What is Okalyashanu?'),('card-2-family-helping-family','Family helping family'),('card-3-how-to-join','How to join'),('okalyashanu-qr-card','QR code card')])}</div>
<h2>Share with the family</h2>
<div class="card"><div class="t"><b>WhatsApp messages</b><span>Ready-made messages to copy into WhatsApp</span></div><a class="btn" href="whatsapp.html">Open messages</a></div>
<div class="card"><img class="qr" style="border:1px solid #e3e4e8" src="{qr_png_data(APP)}" alt=""><div class="t"><b>QR code card</b><span>Print it or send it as a picture</span></div><a class="btn" href="okalyashanu-qr-card.png" download>Download QR card</a></div>
</main></body></html>'''
(OUT / 'index.html').write_text(index, encoding='utf-8')
msgs = ''.join(f'<div class="msg"><h3>{html.escape(t)}</h3><pre id="m{i}">{html.escape(m)}</pre><div class="row"><button class="btn" data-i="{i}">Copy</button><a class="btn ghost" href="https://wa.me/?text={__import__("urllib.parse").parse.quote(m)}" target="_blank" rel="noopener">Send on WhatsApp</a></div></div>' for i, (t, m) in enumerate(MESSAGES))
wa = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Okalyashanu: WhatsApp messages</title>
<link rel="icon" href="../icons/favicon-32.png">{FONT}<style>{PAGE_CSS}</style></head><body><main>
<header><img src="../icons/icon-192.png" alt=""><h1>WhatsApp messages<small>Copy and paste to share the app with the family</small></h1></header>
<p><a href="./">← Guides &amp; downloads</a> · <a href="../">Open the app</a></p>{msgs}</main>
<script>document.addEventListener('click',async e=>{{const b=e.target.closest('[data-i]');if(!b)return;const t=document.getElementById('m'+b.dataset.i).textContent;
try{{await navigator.clipboard.writeText(t);}}catch{{const r=document.createRange();r.selectNodeContents(document.getElementById('m'+b.dataset.i));getSelection().removeAllRanges();getSelection().addRange(r);document.execCommand('copy');}}
b.textContent='Copied ✓';setTimeout(()=>b.textContent='Copy',1800);}});</script></body></html>'''
(OUT / 'whatsapp.html').write_text(wa, encoding='utf-8')
shutil.rmtree(TMP, ignore_errors=True)
videos.build()
print('pages + messages done')
