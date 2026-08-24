# 📺 Layher Streaming

The Layher family streaming HQ — a mobile web app that answers, in two taps:

1. **What streaming services do we have?** (and which ones exist that we don't)
2. **Whose account is it, who pays, and what does it cost?**
3. **How do I log in?** (tap the service → login info with copy buttons)
4. **What's about to charge us?** (the next two weeks of billing dates)
5. **Who owes whom?** (splits each bill among the people who actually watch it)

Built as a single-page app for **Firebase Hosting** with **Google sign-in** and a
family-only allowlist. Every U.S. streaming service is pre-loaded with its current
plans and prices, plus a flag for the ones that can be consolidated onto the
family **Amazon Prime** account as Prime Video Channels.

**Family:** Jerry, Patty, BJ, Tabitha, Danny, Nicki, Amanda, Matt & Peyton Layher.

### What it does

| | |
|---|---|
| **Cost dashboard** | Family total per month and per year, broken out by who pays |
| **Charging soon** | Every bill landing in the next 14 days, with the running total |
| **Price watcher** | Flags a service when its published price no longer matches what we last confirmed — one tap to accept the new price |
| **Rotation planner** | Mark a service "we rotate this one", set a cancel-by date, and it stays on the home tab until you deal with it |
| **Settle up** | Splits each service among the people who actually watch it, then works out the fewest payments that square everyone |
| **Prime consolidation** | Flags anything we pay for directly that could ride on the family Amazon account instead |
| **Logins** | Username, password (hidden by default), profile PIN, and which phone gets the 2-step code |

---

## Try it locally

Running the app from a plain file server (rather than the deployed URL) still
works, and `?demo=1` fills it with sample data so you can see every feature
without typing anything in:

```bash
cd public
python3 -m http.server 8080
# http://localhost:8080          — the real thing, signs in with Google
# http://localhost:8080/?demo=1  — sample data, no sign-in
```

---

### One file you can text to someone

```bash
python3 tools/build-standalone.py            # → layher-streaming-standalone.html
```

Inlines the styles, scripts and all 45 logos into a single file that opens with
no server and no network. It's pinned to the local sandbox — no sign-in, and it
can't read or write the family's real list — so it's safe to hand around.

---

## Firebase setup — what's already done

The project **`layher-streaming`** is wired up and its config is committed in
[`public/firebase-config.js`](public/firebase-config.js), so there's nothing to
paste. Verified against the live project:

- ✅ Project created and the web app registered
- ✅ Firestore database exists and refuses anonymous reads
- ✅ Hosting site `layher-tv` is the deploy target
- ⚠️ `layher-tv.web.app` still needs adding to the sign-in authorized domains
  (step 1 below)

> Those config values aren't secrets — Google intends them to ship in client-side
> code. What keeps the logins private is Google sign-in plus the `allowlist`
> collection enforced by [`firestore.rules`](firestore.rules).

### What's left

Deploys go to the **`layher-tv`** site (set in `firebase.json`), so the app
will live at **https://layher-tv.web.app**.

**1. Authorize that domain for sign-in** — this one bites if you skip it. The
project currently trusts only `localhost` and the `layher-streaming.*` domains,
so Google sign-in on `layher-tv.web.app` fails until you add it:
Firebase console → **Authentication** → **Settings** → **Authorized domains** →
**Add domain** → `layher-tv.web.app`.

**2. Switch on Google sign-in** (if it isn't already) — **Authentication** →
**Sign-in method** → **Google** → Enable → pick a support email → Save.

Miss either one and the app says exactly which is wrong when you tap sign in,
rather than failing silently.

**3. Deploy**
```bash
firebase deploy
```
The project alias and the target site are both committed, so there's nothing to
pick. This publishes the app *and* the Firestore security rules. Text
**https://layher-tv.web.app** to the family — on iPhone, Share → **Add to Home
Screen** installs it like a real app.

**4. Add yourself to the guest list (once)**
Open the app and sign in. You'll land on an *"Almost in!"* screen — expand
**"Setting this up for the first time?"** and it walks you through creating the
one `allowlist` document, with your own email already filled in as the ID.

**5. Add the rest of the family**
In the app → **Family** tab → *Who can open this app* → add each person's Gmail
address. They sign in with Google and see everything. You never need the
Firebase console again.

---

## How the pieces fit

| File | What it is |
|---|---|
| `public/index.html` | App shell |
| `public/app.js` | All UI logic (vanilla JS, no build step) |
| `public/data.js` | **The catalog**: every streaming service, tier, and price |
| `public/store.js` | Persistence: Firestore when configured, localStorage preview otherwise |
| `public/firebase-config.js` | Firebase project keys (already filled in) |
| `public/lib.js` | Pure helpers: billing dates, settle-up math, price drift |
| `public/logos/` | Official service logos (SVG/PNG) |
| `tools/build-standalone.py` | Bundles everything into one shareable HTML file |
| `test/lib.test.js` | Unit tests for the money and date math |
| `test/browser.mjs` | End-to-end checks for the interactive bits |
| `firestore.rules` | Family-only security rules |
| `firebase.json` | Hosting + Firestore deploy config |

**Data model (Firestore):**
- `allowlist/{email}` — who may open the app. Doc ID = lowercase Gmail.
- `subscriptions/{serviceId}` — one doc per service:

  | field | what it holds |
  |---|---|
  | `owned` | whether we subscribe |
  | `tierId`, `cycle` | which plan, billed monthly or annually |
  | `customPrice` | what we actually pay, when it isn't the list price |
  | `owner`, `payer` | whose account it is / whose card it hits |
  | `billedVia` | direct, Prime channel, Apple, Google, bundle… |
  | `renewalDate` | `YYYY-MM-DD` billing anchor; the app rolls it forward |
  | `rotating`, `cancelBy` | rotation planner |
  | `watchers` | who actually uses it — drives the settle-up split |
  | `priceSnapshot` | list price when we last confirmed it — drives the price watcher |
  | `login {user, pass, pin}`, `twofa`, `notes` | how to get in |
  | `updatedBy`, `updatedAt` | who touched it last |

## Tests

```bash
npm test           # unit tests — no dependencies, runs anywhere Node does
```

The browser suite drives a real Chromium through the watcher chips, renewal
dates, rotation, the price watcher and settle-up:

```bash
npm install --no-save playwright-core
(cd public && python3 -m http.server 8899) &
npm run test:browser
```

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

## Ideas for later

- Push or email nudges a few days before a big charge (needs Cloud Functions)
- A "what did we spend last year" history, built from monthly snapshots
- Watch-time reality check: flag services nobody is marked as watching
- Per-service renewal reminders that survive the app being closed
