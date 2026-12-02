# 📺 Layher Streaming

The Layher family streaming HQ — a mobile web app that answers, in two taps:

1. **What streaming services do we have?** (and which ones exist that we don't)
2. **Whose account is it, who pays, and what does it cost?**
3. **How do I log in?** (tap the service → login info with copy buttons)
4. **What's about to charge us?** (the next two weeks of billing dates)

Built as a single-page app for **Firebase Hosting** with **Google sign-in** and a
family-only allowlist. Every U.S. streaming service is pre-loaded with its current
plans and prices, plus a flag for the ones that can be consolidated onto the
family **Amazon Prime** account as Prime Video Channels.

**Family:** Jerry, Patty, BJ, Tabitha, Danny, Nicki, Amanda, Matt & Payton Layher,
in four homes: Jerry & Patty's (with Amanda), BJ & Tabitha's, Danny & Nicki's,
and Matt & Payton's. The point is one vault that helps the whole family spend less.

### What it does

| | |
|---|---|
| **Ours tab** | Just your home's services, total, bills coming up and price changes. Whose home it is comes from who BJ says the login is (Admin tab), else the Google name, else you pick once on this device |
| **Admin tab (BJ only)** | Approve or turn down sign-in requests, remove people, say who each login is, and move people between homes or add someone — homes are labeled by who lives there ("Jerry, Patty & Amanda's") |
| **Charging soon** | Every bill landing in the next 14 days, with the running total |
| **Price watcher** | Flags a service when its published price no longer matches what we last confirmed — one tap to accept the new price |
| **Rotation planner** | Mark a service "we rotate this one", set a cancel-by date, and it stays on the home tab until you deal with it |
| **Save tab** | Every service anyone in the family pays for, one card each, showing which of the 4 homes has it and what to do: consolidate (paid twice, already inside a bigger plan, or cheaper as a bundle), move to Prime, each home needs its own, or already shared. Plus how far Prime's 4 streams stretch |
| **Walmart+ picks** | Walmart+ includes one free ad-supported service (Peacock Premium or Paramount+ Essential, switchable every 90 days). Each membership records its pick; the Save tab flags paid Peacock/Paramount+ a pick already covers, and offers unset picks for what the family pays for (exact matches first, step-downs called out) |
| **Sharing badges** | Every service says how it behaves when another house uses the login — shares easily, works with a hassle, or one home only |
| **More than one account** | A service can be saved once per home ("+ Another home has its own…"), so doubles show up |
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

**4. Sign in as the primary admin**
Open the app and sign in with **ben.layher@gmail.com** (BJ). The guest list
seeds itself: the rules let that one address create its own `allowlist` entry
on first sign-in, so there's no document to make by hand.

**5. Let the family in**
Everyone signs in with their own Google account (Google is the only sign-in
the rules accept). Anyone BJ hasn't approved lands on a *"Waiting for BJ"*
screen, and their request shows up in BJ's **Admin** tab — a tab only BJ sees.
BJ taps **Approve** and their screen opens into the app by itself. BJ can also
approve someone ahead of time by Gmail address, and remove anyone. Only BJ can
do any of this; the database rules enforce it, not just the app.

---

## How the pieces fit

| File | What it is |
|---|---|
| `public/index.html` | App shell |
| `public/app.js` | All UI logic (vanilla JS, no build step) |
| `public/data.js` | **The catalog**: every streaming service, tier and price, plus the households, how each service shares between homes, and the overlap and bundle rules |
| `public/store.js` | Persistence: Firestore when configured, localStorage preview otherwise |
| `public/firebase-config.js` | Firebase project keys (already filled in) |
| `public/lib.js` | Pure helpers: billing dates, costs, record ids, price drift |
| `public/savings.js` | The Save tab's analysis — doubles, bundles, Prime moves, per-home needs |
| `public/logos/` | Official service logos (SVG/PNG) |
| `tools/build-standalone.py` | Bundles everything into one shareable HTML file |
| `test/lib.test.js` | Unit tests for the money and date math |
| `test/savings.test.js` | Unit tests for the Save tab's analysis |
| `test/browser.mjs` | End-to-end checks for the interactive bits |
| `test/rules.test.mjs` | Security-rule tests run against the local Firestore emulator |
| `firestore.rules` | Family-only security rules |
| `firebase.json` | Hosting + Firestore deploy config |

**Data model (Firestore):**
- `allowlist/{email}` — who may open the app. Doc ID = lowercase Gmail.
  Only the **primary admin** (`PRIMARY_ADMIN` in `public/lib.js`, mirrored in
  `firestore.rules` — change both together) can read the list, approve, edit
  or remove anyone. The admin can't be removed and can add themselves on first
  sign-in. Everyone else can only check their own entry.
- `settings/homes` — who lives in which home (`{ homes: [{ id, members }] }`). Everyone approved can read it; only BJ can change it. Home ids never change.
- `accessRequests/{email}` — "let me in" requests. A signed-in Google user can
  file one pending request for their own address and see its status; only the
  admin can see the list, approve (which writes the allowlist) or deny.
- `subscriptions/{recordId}` — one doc per account. The first account for a
  service uses the service id (`netflix`); another home's account of the same
  service adds a suffix (`netflix~lq3x9a`).

  | field | what it holds |
  |---|---|
  | `owned` | whether we subscribe |
  | `tierId`, `cycle` | which plan, billed monthly or annually |
  | `customPrice` | what we actually pay, when it isn't the list price |
  | `owner` | whose account it is — also tells the Save tab which home it's in |
  | `payer` | legacy field, no longer shown — kept as saved |
  | `billedVia` | direct, Prime channel, Apple, Google, bundle… |
  | `renewalDate` | `YYYY-MM-DD` billing anchor; the app rolls it forward |
  | `rotating`, `cancelBy` | rotation planner |
  | `watchers` | legacy field from the old settle-up feature — no longer shown or used |
  | `priceSnapshot` | list price when we last confirmed it — drives the price watcher |
  | `login {user, pass, pin}`, `twofa`, `notes` | how to get in |
  | `updatedBy`, `updatedAt` | who touched it last |

## Tests

```bash
npm test           # unit tests — no dependencies, runs anywhere Node does
```

The browser suite drives a real Chromium through saving a service, renewal
dates, rotation, the price watcher, the Save tab, a second home's account and the
Family tab:

```bash
npm install --no-save playwright-core
(cd public && python3 -m http.server 8899) &
npm run test:browser
```

## Where the stream limits come from

`STREAMS` in `public/data.js` was researched on Dec 1, 2026: two independent
passes for the services the family has, and a number only went in as fact when
both agreed and the service's own help page said it. Numbers only reviews give
are flagged `unconfirmed` and the app says "Not confirmed by …". Key sources:
Netflix help.netflix.com/en/node/24926 · Disney+ help.disneyplus.com/article/disneyplus-concurrent-streams ·
HBO Max help.hbomax.com (simultaneous streams) · Paramount+ help.paramountplus.com (US, May 2026) ·
Peacock peacocktv.com/help/article/how-many-streams-can-i-view-concurrently · Apple support.apple.com/118239 ·
YouTube TV support.google.com/youtubetv/answer/7251139 and /10383365 · Crunchyroll crunchyroll.com/premium (plan table) ·
Prime Video: Amazon's Prime Video Ultra help page and aboutamazon.com announcement (4 / 5 / 2 on the same title; older
Amazon pages still say 3). Prime Video Channels share the Prime account's pool; Amazon says some channels are stricter
but doesn't name them.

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
