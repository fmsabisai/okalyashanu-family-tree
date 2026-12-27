# Okalyashanu Family Tree

The Okalyashanu family tree and family network: a family tree drawn as a pearl millet plant, member profiles and skills, chat, events and volunteering. Backed by Firebase, installable on Android, iPhone, iPad and computers.

- **Open the app:** https://okalyashanu-family-tree.web.app
- **Guides & Android app (download page):** https://okalyashanu-family-tree.web.app/guide/
- GitHub Pages mirror: https://fmsabisai.github.io/okalyashanu-family-tree/

## Downloads

| What | File |
|---|---|
| 📱 **Android app (APK)** | [okalyashanu-family-tree.apk](docs/downloads/okalyashanu-family-tree.apk?raw=1) |
| 🎬 **Video adverts for WhatsApp** (3 films) | [Watch and download](https://fmsabisai.github.io/okalyashanu-family-tree/guide/videos.html) |
| ⚡ Quick start (2 pages) | [01-Quick-Start.pdf](docs/guide/01-Quick-Start.pdf?raw=1) |
| 📘 Complete user guide (11 pages) | [02-Complete-User-Guide.pdf](docs/guide/02-Complete-User-Guide.pdf?raw=1) |
| 🔑 Sign in without a Google account (1 page) | [03-Sign-in-without-Google.pdf](docs/guide/03-Sign-in-without-Google.pdf?raw=1) |
| 🤝 Helping relatives: helpers / proxies (2 pages) | [04-Helping-Relatives.pdf](docs/guide/04-Helping-Relatives.pdf?raw=1) |
| 📲 Installing the app: Android, iPhone, iPad, Mac, Windows (1 page) | [05-Installing-the-App.pdf](docs/guide/05-Installing-the-App.pdf?raw=1) |
| 🛡️ For the admin and Onkungulu Yezimo (1 page) | [06-Admin-and-Onkungulu-Yezimo.pdf](docs/guide/06-Admin-and-Onkungulu-Yezimo.pdf?raw=1) |
| 💬 WhatsApp messages to copy | [WhatsApp-messages.md](docs/guide/WhatsApp-messages.md) · [.txt](docs/guide/WhatsApp-messages.txt?raw=1) · [web page with copy buttons](https://okalyashanu-family-tree.web.app/guide/whatsapp.html) |
| 🖼️ Picture cards for WhatsApp groups | [What is Okalyashanu?](docs/guide/card-1-what-is-okalyashanu.png?raw=1) · [Family helping family](docs/guide/card-2-family-helping-family.png?raw=1) · [How to join](docs/guide/card-3-how-to-join.png?raw=1) |
| 📊 Family at a glance (live) | Generated in the app anytime: Overview → **Share as picture** (members only; totals only, no names) |
| 🔳 QR code card | [okalyashanu-qr-card.png](docs/guide/okalyashanu-qr-card.png?raw=1) |

### Install in short
- **Android:** download the APK above (allow your browser to install apps when asked), or open the site in Chrome → ⋮ → *Install app*.
- **iPhone / iPad:** open the site in **Safari** → Share → *Add to Home Screen*.
- **Mac:** Safari → File → *Add to Dock*.  **Windows:** Chrome/Edge → install icon in the address bar.

## Features
- **Overview dashboard**: family numbers and animated charts (ages, work status, skills, professions, help on offer, businesses, places). Tap a bar to see who.
- **Family tree** as a pannable, zoomable pearl millet plant (D3), with lineage, an Outline view, search, and a memorial style for relatives who passed away.
- **Profiles & skills directory**: work, profession, skills, business, “looking for work”, “available to help”, with contact buttons. Visible to members only.
- **Online presence and one-to-one chat.**
- **Events**: weddings, funerals and gatherings, with map location, tasks and volunteers, plus Google Calendar invites and .ics files.
- **Sign-in**: Google, or **without a Google account** (the device is the key, approved by the admin).
- **Roles**: admin · **Onkungulu Yezimo** (trusted knowledge keepers, recommended by members) · helpers (proxies for relatives who are not comfortable with technology) · verified members.
- **Accessibility**: A−/A+ text size, high-contrast mode, keyboard and screen-reader support.

## Structure
```
docs/                 the app (served by Firebase Hosting and GitHub Pages)
  index.html, css/app.css, js/app.js, js/firebase-config.js, manifest.webmanifest, sw.js, icons/
  guide/              PDF guides, WhatsApp messages, QR card, download page (built by guide/build.py)
  downloads/          Android APK (Trusted Web Activity)
  .well-known/        assetlinks.json, which lets the Android app open full screen
guide/build.py        builds the guides from guide/img screenshots: python guide/build.py
apps-script/Code.gs   photo gateway to a private Google Drive folder
firestore.rules       security rules (who can read and edit what)
```

## Deploy
```bash
firebase deploy --only hosting,firestore   # Firebase
git push                                   # GitHub Pages (serves /docs from main)
```
The Android app wraps the live site, so web changes reach it automatically. It is rebuilt only to change its icon, name or version. The signing key is kept outside this repository.
