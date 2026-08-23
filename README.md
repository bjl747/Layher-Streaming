# 📺 Layher Streaming

The Layher family streaming HQ — a mobile web app that answers three questions in two taps:

1. **What streaming services do we have?** (and which ones exist that we don't)
2. **Whose account is it, who pays, and what does it cost?**
3. **How do I log in?** (tap the service → login info with copy buttons)

Built as a single-page app for **Firebase Hosting** with **Google sign-in** and a
family-only allowlist. Every U.S. streaming service is pre-loaded with its current
plans and prices, plus a flag for the ones that can be consolidated onto the
family **Amazon Prime** account as Prime Video Channels.

**Family:** Jerry, Patty, BJ, Tabitha, Danny, Nicki, Amanda, Matt & Peyton Layher.

---

## Try it right now (before Firebase)

The app runs in **preview mode** until Firebase is connected — no sign-in, data
saved only in that browser. Great for kicking the tires:

```bash
cd public
python3 -m http.server 8080
# open http://localhost:8080 on your phone or computer
```

---

## One-time Firebase setup (about 10 minutes)

### 1. Create the project
1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Add project**.
2. Name it something like `layher-streaming`. (Google Analytics: off is fine.)

### 2. Register the web app & paste the config
1. In the project: **Project settings** (gear) → **Your apps** → click the **`</>`** (Web) icon.
2. Nickname: `Layher Streaming`. **Don't** check "Firebase Hosting" here (the CLI handles it).
3. Copy the `firebaseConfig = { ... }` object it shows you.
4. Open [`public/firebase-config.js`](public/firebase-config.js) in this repo and paste it in,
   replacing `export const firebaseConfig = null;` with
   `export const firebaseConfig = { ...what you copied... };`

### 3. Turn on Google sign-in
1. **Build → Authentication → Get started**.
2. **Sign-in method** tab → **Google** → Enable → pick a support email → Save.

### 4. Create the database
1. **Build → Firestore Database → Create database**.
2. Pick the location closest to home (e.g. `nam5 (us-central)`), **Production mode**.

### 5. Add yourself to the guest list (bootstrap)
The security rules only let people in whose email is on the allowlist, so seed it
with your own:
1. In **Firestore Database → Data**: **Start collection** → ID: `allowlist`.
2. Document ID: **your gmail address, all lowercase** (e.g. `layher.studios@gmail.com`).
3. Add one field: `name` (string) = `BJ`. Save.

After that you never touch the console again — everyone else gets added from the
app's **Family** tab.

### 6. Deploy
```bash
npm install -g firebase-tools
firebase login
firebase use --add        # pick your project, alias "default"
firebase deploy           # pushes hosting + the security rules in firestore.rules
```

Your app is now live at `https://YOUR-PROJECT-ID.web.app` — text that link to the
family. On iPhone: Share → **Add to Home Screen** and it installs like a real app.
Android offers the install banner automatically.

> The deploy also publishes [`firestore.rules`](firestore.rules). If you ever edit
> rules, `firebase deploy --only firestore:rules` pushes just those.

### 7. Add the family
Open the app → **Family** tab → *Who can open this app* → add each person's
Gmail address. Done — they sign in with Google and see everything.

---

## How the pieces fit

| File | What it is |
|---|---|
| `public/index.html` | App shell |
| `public/app.js` | All UI logic (vanilla JS, no build step) |
| `public/data.js` | **The catalog**: every streaming service, tier, and price |
| `public/store.js` | Persistence: Firestore when configured, localStorage preview otherwise |
| `public/firebase-config.js` | Your Firebase project keys (paste in step 2) |
| `public/logos/` | Official service logos (SVG/PNG) |
| `firestore.rules` | Family-only security rules |
| `firebase.json` | Hosting + Firestore deploy config |

**Data model (Firestore):**
- `allowlist/{email}` — who may open the app. Doc ID = lowercase Gmail.
- `subscriptions/{serviceId}` — one doc per service: `owned`, `tierId`, `cycle`,
  `customPrice`, `owner`, `payer`, `billedVia`, `login {user, pass, pin}`,
  `twofa`, `notes`, `updatedBy`, `updatedAt`.

## Updating prices later

Streaming prices drift constantly. Two ways to stay accurate:
- **Per-service:** each subscription has a *"What we actually pay"* field — set it
  and the app uses that number regardless of the catalog.
- **Catalog-wide:** edit `public/data.js` (every tier/price lives there, clearly
  labeled), bump the `PRICES_VERIFIED` date at the top, and `firebase deploy`.

## A word about storing passwords here

This app stores streaming logins in **plain text** in your Firestore database, on
purpose, so the family can actually read them. That's a reasonable trade for
$8/mo TV accounts, protected by three layers: Google sign-in, the email
allowlist, and Firestore rules that block everyone else. It is **not** the place
for banking passwords, and don't reuse a banking password on Netflix. Only add
people to the allowlist you'd hand the remote to.

## Ideas already on the roadmap

- Renewal-date field + "what's charging this week" view
- Mark services "rotating" (subscribe a month, binge, cancel) with reminders
- Price-change watcher that flags when a catalog price no longer matches reality
- Settle-up view (who owes whom based on who pays vs. who watches)
