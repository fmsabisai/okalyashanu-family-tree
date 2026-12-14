# Okalyashanu Family Tree

An interactive, accessible family-tree web app (installable on Android & iOS as a PWA), backed by Firebase.

- **Live (Firebase):** https://okalyashanu-family-tree.web.app
- **Live (GitHub Pages):** https://fmsabisai.github.io/okalyashanu-family-tree/

## Features
- Animated, zoomable tree (D3) – tap a person to reveal their children, with ripple/burst effects and lineage highlighting
- Details panel with lineage, children, notes and actions
- Search with keyboard support, and a screen-reader friendly **List view**
- Accessibility: Montserrat type, WCAG AA+ colour contrast, **A− / A+** text size, **High-contrast** mode, large touch targets, keyboard navigation, reduced-motion support
- Google sign-in with roles:
  - **Admin** – edit / add / delete anyone, link Google accounts to people, approve requests
  - **Linked member** – edit their own node, add children, edit their children's details
  - Anyone signed-in can press **“This is me”** on their node to request a link
- Real-time sync + offline cache; installable app (Add to Home Screen)

## Structure
```
docs/                 the app (served by Firebase Hosting and GitHub Pages)
  index.html, css/app.css, js/app.js, js/firebase-config.js, manifest.webmanifest, sw.js, icons/
firestore.rules       security rules (who can edit what)
firebase.json         hosting + firestore config
scripts/seed.js       one-off importer from data.json
```

## Data model (Firestore)
| Collection | Doc id | Fields |
|---|---|---|
| `persons` | auto (`root` for the root) | `name`, `note?`, `parentId`, `order`, timestamps |
| `admins` | lower-case email | `role` – add docs here (console) to make more admins |
| `owners` | lower-case email | `personId`, `personName` – which node a Google account manages |
| `claims` | lower-case email | pending “This is me” requests |

## Deploy
```bash
firebase deploy --only hosting,firestore   # Firebase
git push                                   # GitHub Pages (serves /docs from main)
```

## Mobile apps
The app is a Progressive Web App:
- **Android:** open the site in Chrome → *Install app* (or the install button in the header).
- **iPhone/iPad:** open in Safari → Share → *Add to Home Screen*.

To publish to the stores, package the live URL with [PWABuilder](https://www.pwabuilder.com) (Android = Trusted Web Activity, iOS = WKWebView wrapper).
