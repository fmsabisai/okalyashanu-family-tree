"""Video adverts page: writes docs/guide/videos.html. Used by build.py; also runs alone:  python guide/videos.py
The films live in docs/downloads/videos/ and are served by GitHub Pages (Firebase Hosting skips downloads/)."""
import html, pathlib
OUT = pathlib.Path(__file__).resolve().parent.parent / 'docs' / 'guide'
SLUG, NAME, ACC, SOFT, EMOJI = 'okalyashanu', 'Okalyashanu', '#1d6b45', '#f7f7f5', '🌾'
APP = f'https://{SLUG}-family-tree.web.app'
BASE = f'https://fmsabisai.github.io/{SLUG}-family-tree/downloads/videos/'
FILMS = [('4-share-your-skills', 'Share your skills', 'Part 1 of 2, about 3 minutes: why it helps to share your profile. Work, customers and helping hands from your own family',
          f'🧰 *Your family may need your skills!*\n\nDJ, photographer, make-up artist, cook, builder, carpenter, welder, helper in the house, or your own business: share your profile, so that the family can find you.\n\nThe next video shows how to do it, step by step. Open the app: {APP}'),
         ('5-how-to-share-your-skills', 'How to share your skills', 'Part 2 of 2, about 3 minutes: every step on the phone, slowly. You can also send this one on its own',
          f'📱 *How to share your skills, step by step*\n\nTake your phone and follow the video slowly. Open {APP}, tap *People*, then *My profile*, and tap everything that you can do.\n\nNot comfortable with phones? Ask a young relative to sit down with you.'),
         ('1-your-place-is-waiting', 'Your place is waiting', 'For relatives who have not joined yet',
          f'{EMOJI} *Your place in the {NAME} family tree is waiting!*\n\nOpen {APP}, sign in, find your name and tap *This is me*. No Google account? You can still join.'),
         ('2-be-their-helper', 'Be their helper', 'For members who can help relatives without smartphones',
          f'🤝 *Be a helper in the {NAME} family tree*\n\nDo you know a relative who is not comfortable with a smartphone? Open their name and tap *Help this person*. Then phone them for their news and enter it for them.\n\n👉 {APP}'),
         ('3-bring-the-family-home', 'Bring the family home', 'For members: invite relatives and recommend an Onkungulu Yezimo',
          f'🌳 *Who is still missing from the {NAME} family tree?*\n\nSend them the link: {APP}\n\nAnd who knows our family best? Open their name and tap *Recommend as Onkungulu Yezimo*.')]
SECTION = f'<h2>Video adverts for WhatsApp</h2><div class="card"><div class="t"><b>5 films to share with the family</b><span>Why and how to share your skills (two short films, also in 4K for the TV), join the tree, help a relative, bring the family home.</span></div><a class="btn" href="videos.html">Watch and download</a></div>'
CSS = f"""*{{box-sizing:border-box}}html{{-webkit-text-size-adjust:100%}}body{{margin:0;font:16px/1.55 Inter,system-ui,sans-serif;color:#16181d;background:{SOFT}}}main{{max-width:1040px;margin:0 auto;padding:24px 16px 60px}}header{{display:flex;align-items:center;gap:12px}}header img{{width:52px;height:52px}}h1{{font-size:1.6rem;margin:0;line-height:1.2}}h1 small{{display:block;font-size:.9rem;color:#5b6070;font-weight:500}}a{{color:{ACC};font-weight:600}}
.films{{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:18px;margin-top:18px}}.film{{background:#fff;border:1px solid #e3e4e8;border-radius:16px;padding:14px}}video{{width:100%;aspect-ratio:9/16;border-radius:12px;background:#000;display:block}}h2{{font-size:1.15rem;margin:14px 0 2px}}p{{margin:0 0 12px}}.film p{{color:#5b6070}}
.btn{{display:flex;justify-content:center;align-items:center;min-height:46px;padding:10px 14px;border-radius:10px;background:{ACC};color:#fff;text-decoration:none;font:inherit;font-weight:600;border:0;cursor:pointer;width:100%;margin-top:8px;text-align:center}}.btn.ghost{{background:#fff;color:#16181d;border:1px solid #d6d8dd}}.btn:focus-visible{{outline:3px solid #16181d;outline-offset:2px}}.tip{{background:#fff;border:1px solid #e3e4e8;border-radius:14px;padding:14px 16px;margin-top:20px}}"""
JS = """document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const say=t=>{b.textContent=t};
if(b.dataset.copy!=null){const t=b.closest('.film').querySelector('template').content.textContent;try{await navigator.clipboard.writeText(t);say('Copied ✓')}catch{say('Could not copy')}setTimeout(()=>say('Copy the message'),1800);return}
if(b.file){try{await navigator.share({files:[b.file]})}catch{}return}
say('Preparing the video…');b.disabled=true;try{const r=await fetch(b.dataset.src);if(!r.ok)throw 0;b.file=new File([await r.blob()],b.dataset.name,{type:'video/mp4'});say(navigator.canShare&&navigator.canShare({files:[b.file]})?'Ready: tap to send':'Please use Download');if(!(navigator.canShare&&navigator.canShare({files:[b.file]})))b.file=null}catch{say('Please use Download')}b.disabled=false});
if(!navigator.canShare)document.querySelectorAll('[data-src]').forEach(b=>b.remove());document.querySelectorAll('video').forEach(v=>v.addEventListener('play',()=>document.querySelectorAll('video').forEach(o=>o!==v&&o.pause())));"""
def size(n):
    p = OUT.parent / 'downloads/videos' / n; return f'{p.stat().st_size / 1e6:.0f} MB' if p.exists() else ''
def big(f):   # the larger versions of a film
    k = [('-tv-4k', '4K for the TV, wide'), ('-mobile-4k', '4K for phones, upright')] if f[0] in '45' else [('', 'Full HD')]
    return ''.join(f'<a class="btn ghost" href="{BASE}{SLUG}-{f}{x}.mp4" download>Download {n} ({size(f"{SLUG}-{f}{x}.mp4")})</a>' for x, n in k)
def build():
    films = ''.join(f'''<section class="film"><video controls playsinline preload="none" poster="{BASE}{SLUG}-{f}.jpg" src="{BASE}{SLUG}-{f}-small.mp4"></video><h2>{t}</h2><p>{d}</p>
<button class="btn" data-src="{BASE}{SLUG}-{f}-small.mp4" data-name="{SLUG}-{f}.mp4">Send on WhatsApp</button><a class="btn ghost" href="{BASE}{SLUG}-{f}-small.mp4" download>Download, saves data ({size(f"{SLUG}-{f}-small.mp4")})</a>{big(f)}<button class="btn ghost" data-copy>Copy the message</button><template>{html.escape(m)}</template></section>''' for f, t, d, m in FILMS)
    (OUT / 'videos.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{NAME}: video adverts</title>
<link rel="icon" href="../icons/favicon-32.png"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>{CSS}</style></head><body><main>
<header><img src="../icons/icon-192.png" alt=""><h1>Video adverts<small>{NAME} Family Tree</small></h1></header><p style="margin-top:12px"><a href="./">← Guides &amp; downloads</a> · <a href="{APP}">Open the app</a></p>
<p>Share these with the family. Send the video first, then paste the message under it so relatives can tap the link.</p><div class="films">{films}</div>
<div class="tip"><b>To watch on the TV:</b> download “4K for the TV” on a computer, copy it to a USB stick, and open it on the television. It is a big file, so use Wi-Fi.</div>
<div class="tip"><b>For WhatsApp Status:</b> download the video, open WhatsApp → Status, and choose it from your gallery. The people in the videos are invented examples.</div></main><script>{JS}</script></body></html>''', encoding='utf-8', newline='\n')
if __name__ == '__main__': build(); print('videos page done')
