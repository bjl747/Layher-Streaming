// ─────────────────────────────────────────────────────────────────────────────
// Layher Streaming — the catalog.
// Every U.S. streaming service, its current plans and prices, and whether it
// can be added to the family Amazon Prime account as a Prime Video Channel.
//
// PRICES_VERIFIED is shown throughout the app. When you update a price,
// update the date too, then `firebase deploy`.
// ─────────────────────────────────────────────────────────────────────────────

export const PRICES_VERIFIED = 'December 1, 2026';

// Who lives under which roof. Sharing limits (Netflix, YouTube TV locals,
// Prime's stream cap) are about homes, not people, so the Save tab works in
// households. These are the starting point: BJ can move people between homes
// and add people in the Admin tab, which saves to Firestore (settings/homes)
// and is applied here with applyHomes(). Home ids never change — imported
// accounts and second-account ids use them.
export const HOUSEHOLDS = [
  { id: 'jerry-patty', members: ['Jerry', 'Patty', 'Amanda'] },
  { id: 'bj-tabitha', members: ['BJ', 'Tabitha'] },
  { id: 'danny-nicki', members: ['Danny', 'Nicki'] },
  { id: 'matt-payton', members: ['Matt', 'Payton'] },
];

// Everyone in the family, in home order.
export const FAMILY = [];

// "Jerry, Patty & Amanda" — a home is labeled by who lives there.
export const homeLabel = (members) => {
  if (!members.length) return 'Empty home';
  if (members.length === 1) return members[0];
  return `${members.slice(0, -1).join(', ')} & ${members[members.length - 1]}`;
};

function relabelHomes() {
  for (const h of HOUSEHOLDS) {
    h.short = homeLabel(h.members);
    h.name = `${h.short}’s`;
  }
  FAMILY.splice(0, FAMILY.length, ...new Set(HOUSEHOLDS.flatMap((h) => h.members)));
}
relabelHomes();

// Apply BJ's saved homes ({ homes: [{ id, members }] }). Unknown ids are
// ignored; a malformed save leaves the defaults alone. Updates the shared
// arrays in place so every module sees the change.
export function applyHomes(saved) {
  const list = saved && Array.isArray(saved.homes) ? saved.homes : null;
  if (!list) return false;
  for (const h of HOUSEHOLDS) {
    const s = list.find((x) => x && x.id === h.id);
    if (s && Array.isArray(s.members)) {
      h.members = s.members.map((m) => String(m || '').trim()).filter(Boolean).slice(0, 20);
    }
  }
  relabelHomes();
  return true;
}

export const CATEGORIES = [
  { id: 'major', name: 'The Big Ones' },
  { id: 'livetv', name: 'Live TV & Cable Replacements' },
  { id: 'premium', name: 'Movie & Premium Channels' },
  { id: 'sports', name: 'Sports' },
  { id: 'anime', name: 'Anime & International' },
  { id: 'specialty', name: 'Specialty' },
  { id: 'perks', name: 'Memberships That Include Streaming' },
  { id: 'free', name: 'Free with Ads' },
];

// Tier fields: monthly = USD/month, annual = USD/year (when offered), notes = what you get.
// primeChannel = { monthly, notes } when the service sells as an Amazon Prime Video
// Channel add-on in the U.S. (billed through Amazon, watched with the Amazon login).

export const SERVICES = [

  /* ───────────────────────── The Big Ones ───────────────────────── */

  {
    id: 'netflix', name: 'Netflix', category: 'major',
    color: '#E50914', logo: 'logos/netflix.svg', logoBg: 'light',
    blurb: 'Originals, movies & the big binge library',
    tiers: [
      { id: 'ads', name: 'Standard with Ads', monthly: 8.99, annual: null, notes: 'Ads · 1080p · 2 streams' },
      { id: 'standard', name: 'Standard', monthly: 19.99, annual: null, notes: 'No ads · 1080p · 2 streams · +1 extra member slot' },
      { id: 'premium', name: 'Premium', monthly: 26.99, annual: null, notes: 'No ads · 4K HDR · 4 streams · +2 extra member slots' },
    ],
    addOns: [
      { name: 'Extra Member (with ads)', monthly: 7.99, notes: 'Add someone outside the household' },
      { name: 'Extra Member (ad-free)', monthly: 9.99, notes: 'Ad-free extra member slot' },
    ],
    primeChannel: null,
    notes: 'Raised prices again March 2026. Password sharing is locked down — Extra Member slots are the legit workaround.',
  },
  {
    id: 'prime-video', name: 'Prime Video', category: 'major',
    color: '#00A8E1', logo: 'logos/prime-video.svg', logoBg: 'light',
    blurb: 'Comes with Prime shipping — plus rentals & Channels',
    tiers: [
      { id: 'prime-monthly', name: 'Amazon Prime (monthly)', monthly: 14.99, annual: null, notes: 'Full Prime: shipping, Prime Video (with ads, HD), Music & more' },
      { id: 'prime-annual', name: 'Amazon Prime (annual)', monthly: null, annual: 139, notes: 'Same Prime, cheaper per month (~$11.58/mo)' },
      { id: 'video-only', name: 'Prime Video only', monthly: 8.99, annual: null, notes: 'Just the video (with ads), no shipping perks' },
      { id: 'young-adults', name: 'Prime for Young Adults', monthly: 7.49, annual: 69, student: true, notes: 'Students / ages 18–24 · 6-month free trial first' },
    ],
    addOns: [
      { name: 'Prime Video Ultra (ad-free)', monthly: 4.99, notes: 'Removes ads + unlocks 4K · also $45.99/yr · replaced the old $2.99 add-on in April 2026' },
    ],
    primeChannel: null,
    notes: 'The family hub. Prime Video Channels bolt other services onto this one account — look for the 📦 badge. Heads up: since April 2026, 4K requires the Ultra add-on.',
  },
  {
    id: 'disney-plus', name: 'Disney+', category: 'major',
    color: '#113CCF', logo: 'logos/disney-plus.svg', logoBg: 'light',
    blurb: 'Disney, Pixar, Marvel, Star Wars, NatGeo',
    tiers: [
      { id: 'basic', name: 'Basic (with ads)', monthly: 12.49, annual: null, notes: 'Ads · up to 4K' },
      { id: 'premium', name: 'Premium (no ads)', monthly: 21.49, annual: 214.99, notes: 'No ads · 4K · downloads' },
    ],
    addOns: [
      { name: 'Extra Member', monthly: 6.99, notes: 'Someone outside the household · $9.99/mo on Premium' },
    ],
    primeChannel: null,
    notes: 'Raised prices Sept 23, 2026 (existing subscribers from Oct 21). Cheapest as part of the Disney bundles — see the Family tab cheat sheet.',
  },
  {
    id: 'hulu', name: 'Hulu', category: 'major',
    color: '#1CE783', logo: 'logos/hulu.svg', logoBg: 'light',
    blurb: 'Next-day network TV & FX originals',
    tiers: [
      { id: 'ads', name: 'Hulu (with ads)', monthly: 12.49, annual: 124.99, notes: 'Ads · next-day network TV · 2 streams' },
      { id: 'no-ads', name: 'Hulu (no ads)', monthly: 21.49, annual: null, notes: 'No ads · downloads' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'Raised prices Sept 23, 2026, alongside Disney+. Merging into Disney+ as a hub — the bundles are usually the better buy.',
  },
  {
    id: 'hbo-max', name: 'HBO Max', category: 'major',
    color: '#191919', logo: 'logos/hbo-max.svg', logoBg: 'light',
    blurb: 'HBO series, Warner Bros. movies, DC',
    tiers: [
      { id: 'basic', name: 'Basic with Ads', monthly: 10.99, annual: 109.99, notes: 'Ads · 1080p · 2 streams' },
      { id: 'standard', name: 'Standard', monthly: 18.49, annual: 184.99, notes: 'No ads · 1080p · 2 streams · downloads' },
      { id: 'premium', name: 'Premium', monthly: 22.99, annual: 229.99, notes: 'No ads · 4K · 4 streams' },
    ],
    addOns: [],
    primeChannel: { monthly: 18.49, notes: 'Standard (ad-free) via Prime. Basic with Ads ($10.99) and Premium 4K ($22.99) are offered there too.' },
    notes: 'Went Max → back to HBO Max in 2025. Same app, new-old name. Prices last raised Oct 2025.',
  },
  {
    id: 'paramount-plus', name: 'Paramount+', category: 'major',
    color: '#0064FF', logo: 'logos/paramount-plus.svg', logoBg: 'light',
    blurb: 'CBS, Star Trek, Yellowstone-verse, NFL on CBS',
    tiers: [
      { id: 'essential', name: 'Essential (with ads)', monthly: 8.99, annual: 89.99, notes: 'Ads · NFL on CBS · no local CBS station' },
      { id: 'premium', name: 'Premium (with Showtime)', monthly: 13.99, annual: 139.99, notes: 'Ad-free on demand · live local CBS · Showtime' },
    ],
    addOns: [],
    primeChannel: { monthly: 13.99, notes: 'Premium w/ Showtime via Prime; the $8.99 Essential channel too. Watch for $2.99 promo months.' },
    notes: 'Raised prices Jan 2026. Also included free with Walmart+ ($12.95/mo).',
  },
  {
    id: 'peacock', name: 'Peacock', category: 'major',
    color: '#000000', logo: 'logos/peacock.svg', logoBg: 'light',
    blurb: 'NBC & Bravo, Premier League, WWE',
    tiers: [
      { id: 'select', name: 'Select', monthly: 8.99, annual: 89.99, notes: 'Ads · NBC/Bravo library only — no most originals or sports' },
      { id: 'premium', name: 'Premium', monthly: 12.99, annual: 129.99, notes: 'Ads · full catalog, live sports, Premier League & WWE' },
      { id: 'premium-plus', name: 'Premium Plus', monthly: 19.99, annual: 199.99, notes: 'Mostly ad-free · downloads · your local NBC live' },
    ],
    addOns: [],
    primeChannel: { monthly: 19.99, notes: 'Premium Plus joined Prime Video Channels in April 2026 — $19.99/mo, same as direct.' },
    notes: 'Raised all plans Aug 2026. Also free with Walmart+ (choice of Peacock or Paramount+).',
  },
  {
    id: 'apple-tv', name: 'Apple TV', category: 'major',
    color: '#000000', logo: 'logos/apple-tv.svg', logoBg: 'light',
    blurb: 'Ted Lasso, Severance & Apple originals',
    tiers: [
      { id: 'monthly', name: 'Apple TV', monthly: 14.99, annual: 119, notes: 'No ads · 4K · 6 family members via Family Sharing' },
    ],
    addOns: [
      { name: 'Apple One bundle', monthly: 21.95, notes: 'Apple TV + Music + Arcade + iCloud, from $21.95/mo (Family $27.95, Premier $39.95)' },
    ],
    primeChannel: { monthly: 14.99, notes: 'Amazon bills $14.99/mo for the channel (per our Dec 2026 statement) — same as going direct since Apple’s Aug 2026 hike.' },
    notes: 'Raised to $14.99 Aug 28, 2026. Dropped the “+” in 2025 — it’s just “Apple TV” now. Direct Apple TV + Peacock bundle: $17.99/mo ($22.99 with ad-free Peacock).',
  },
  {
    id: 'youtube-premium', name: 'YouTube Premium', category: 'major',
    color: '#FF0000', logo: 'logos/youtube-premium.png', logoBg: 'light',
    blurb: 'Ad-free YouTube + YouTube Music',
    tiers: [
      { id: 'lite', name: 'Premium Lite', monthly: 8.99, annual: null, notes: 'Ad-free on most videos · no Music or downloads' },
      { id: 'individual', name: 'Individual', monthly: 15.99, annual: 159.99, notes: 'Ad-free + background play + YouTube Music' },
      { id: 'family', name: 'Family', monthly: 26.99, annual: null, notes: 'Up to 6 people in the household' },
      { id: 'student', name: 'Student', monthly: 8.99, annual: null, student: true, notes: 'Verified students' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'Prices jumped ~15% in 2026 (first hike since 2023). The Family plan is still the family move — 6 people for less than 2 Individuals.',
  },

  /* ───────────────────── Live TV & Cable Replacements ───────────────────── */

  {
    id: 'youtube-tv', name: 'YouTube TV', category: 'livetv',
    color: '#FF0000', logo: 'logos/youtube-tv.png', logoBg: 'light',
    blurb: 'Cable replacement — 100+ live channels',
    tiers: [
      { id: 'base', name: 'Base Plan', monthly: 82.99, annual: null, notes: '100+ channels · unlimited DVR · 3 streams' },
      { id: 'sports', name: 'Sports Plan', monthly: 64.99, annual: null, notes: 'Locals + every ESPN, FS1, SEC/ACC — no filler' },
      { id: 'sports-news', name: 'Sports + News Plan', monthly: 71.99, annual: null, notes: 'Sports Plan + CNN, Fox News, MSNBC, CNBC' },
      { id: 'entertainment', name: 'Entertainment Plan', monthly: 54.99, annual: null, notes: '~60 channels: locals, FX, Bravo, HGTV, Food — no sports' },
      { id: 'news-ent-family', name: 'News + Entertainment + Family', monthly: 69.99, annual: null, notes: 'Entertainment + news + Disney, Nick & Cartoon Network' },
      { id: 'spanish', name: 'Spanish Plan', monthly: 34.99, annual: null, notes: '28+ Spanish-language channels · standalone' },
    ],
    addOns: [
      { name: '4K Plus', monthly: 9.99, notes: '4K + unlimited home streams' },
      { name: 'Sports Plus', monthly: 10.99, notes: 'NFL RedZone + 13 more sports networks' },
      { name: 'Spanish Plus', monthly: 14.99, notes: '25+ Spanish channels on top of a base plan' },
      { name: 'NFL Sunday Ticket', monthly: 30, months: 8, notes: '2026–27 season: YouTube lists $30/mo for 8 months ($240) for new customers; about $378 for returning ones. Needs the YouTube TV plan.' },
    ],
    primeChannel: null,
    notes: 'Genre plans launched Feb 2026, and the signup flow also offers mix-and-match combos (Sports/News/Entertainment/Family) at roughly $63–78/mo. New-user promos usually take $10–20 off the first months.',
  },
  {
    id: 'hulu-live', name: 'Hulu + Live TV', category: 'livetv',
    color: '#1CE783', logo: 'logos/hulu-live.svg', logoBg: 'light',
    blurb: 'Live TV bundled with Hulu, Disney+ & ESPN',
    tiers: [
      { id: 'ads', name: 'With Ads', monthly: 99.99, annual: null, notes: '95+ live channels + Disney+ (ads) & ESPN Select included' },
      { id: 'no-ads', name: 'No Ads', monthly: 109.99, annual: null, notes: 'Ad-free on-demand + Disney+ Premium & ESPN Select · no free trial' },
    ],
    addOns: [
      { name: 'Unlimited Screens', monthly: 9.99, notes: 'Unlimited streams at home' },
      { name: 'Sports Add-on', monthly: 9.99, notes: 'NFL RedZone + sports networks' },
      { name: 'HBO Max add-on', monthly: 10.99, notes: '' },
    ],
    primeChannel: null,
    notes: 'Jumped again to $99.99 in Sept 2026 (third hike in a row) — but it bundles Hulu, Disney+ & ESPN, so do the math before dropping it. Now operated by Fubo (70% Disney-owned), still sold as Hulu.',
  },
  {
    id: 'sling', name: 'Sling TV', category: 'livetv',
    color: '#00B9FF', logo: 'logos/sling.svg', logoBg: 'light',
    blurb: 'Cheaper skinny cable bundles',
    tiers: [
      { id: 'essentials', name: 'Essentials', monthly: 19.99, annual: null, notes: 'ESPN, ESPN2, Disney, Freeform, Hallmark Mystery & more · 1 stream · 50 hrs DVR (Apr 2026)' },
      { id: 'select', name: 'Select', monthly: 19.99, annual: null, notes: 'Budget plan: Fox News, FS1, NFL Network, FX & more · $25–30 with locals' },
      { id: 'essentials-select', name: 'Essentials + Select', monthly: 34.99, annual: null, notes: 'Both budget plans · $40–45 with locals' },
      { id: 'orange', name: 'Orange', monthly: 45.99, annual: null, notes: 'ESPN & Disney channels · 1 stream' },
      { id: 'blue', name: 'Blue', monthly: 45.99, annual: null, notes: 'Fox/NBC & news · 3 streams · $50–55 in markets with local stations' },
      { id: 'combo', name: 'Orange + Blue', monthly: 60.99, annual: null, notes: 'Everything in both · up to ~$70 in local-station markets' },
    ],
    addOns: [
      { name: 'Unlimited DVR + Replays', monthly: 5, notes: 'Was “DVR Plus”' },
      { name: 'Sports Extra', monthly: 11, notes: '$15 on the two-plan combos · News Extra $6 · 50+ Extras from ~$3/mo' },
    ],
    primeChannel: null,
    notes: 'Price depends on your ZIP — markets with local ABC/Fox/NBC pay several dollars more. Day/Weekend/Week passes were discontinued in fall 2026.',
  },
  {
    id: 'fubo', name: 'Fubo', category: 'livetv',
    color: '#FA4616', logo: 'logos/fubo.svg', logoBg: 'light',
    blurb: 'Sports-first live TV',
    tiers: [
      { id: 'sports-news', name: 'Sports + News', monthly: 64.99, annual: null, notes: 'Skinny sports bundle — full ESPN suite + ESPN Unlimited included' },
      { id: 'pro', name: 'Pro', monthly: 88.99, annual: null, notes: '216+ channels · plus a regional-sports fee of up to ~$17/mo in most markets' },
      { id: 'elite', name: 'Elite', monthly: 98.99, annual: null, notes: '280+ channels + 4K' },
      { id: 'latino', name: 'Latino', monthly: 19.99, annual: null, notes: '50+ Spanish channels incl. Telemundo' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'Wild year: lost NBCU channels, re-signed them, then raised English plans $15 in July 2026. Higher Ultimate (~$114) and Deluxe (~$119) tiers exist too. Fubo also runs Hulu + Live TV now.',
  },
  {
    id: 'directv-stream', name: 'DIRECTV Stream', category: 'livetv',
    color: '#00A6D6', logo: 'logos/directv-stream.svg', logoBg: 'light',
    blurb: 'Satellite lineup, no dish',
    tiers: [
      { id: 'entertainment', name: 'Entertainment', monthly: 94.99, annual: null, notes: '90+ channels · ESPN Unlimited included' },
      { id: 'choice', name: 'Choice', monthly: 99.99, annual: null, notes: '125+ channels incl. regional sports (RSN fee up to $23.99 extra)' },
      { id: 'ultimate', name: 'Ultimate', monthly: 129.99, annual: null, notes: '160+ channels' },
      { id: 'premier', name: 'Premier', monthly: 169.99, annual: null, notes: '185+ channels incl. premiums' },
      { id: 'mysports', name: 'MySports genre pack', monthly: 64.99, annual: null, notes: 'ESPN suite + FS1 + locals — sports only' },
      { id: 'myentertainment', name: 'MyEntertainment genre pack', monthly: 42.99, annual: null, notes: '60+ channels + Disney+, Hulu & HBO Max ad tiers included' },
      { id: 'mynews', name: 'MyNews genre pack', monthly: 44.99, annual: null, notes: '10+ news channels' },
      { id: 'mykids', name: 'MyKids genre pack', monthly: 20.99, annual: null, notes: '10+ kids channels + Disney+ Basic' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'Raised most prices June 2026, then Entertainment/Choice/Ultimate went up another $5 late 2026. Signature-package pricing can vary by account (Premier price unconfirmed). First-month promos usually take $25–40 off.',
  },
  {
    id: 'philo', name: 'Philo', category: 'livetv',
    color: '#3A19A8', logo: 'logos/philo.png', logoBg: 'light',
    blurb: 'Budget entertainment channels — no sports',
    tiers: [
      { id: 'free', name: 'Free Channels', monthly: 0, annual: null, notes: 'Limited free tier · no card needed' },
      { id: 'essential', name: 'Essential', monthly: 25, annual: 275, notes: '70+ channels · unlimited DVR · no sports or locals' },
      { id: 'bundle-plus', name: 'Bundle+', monthly: 33, annual: 360, notes: 'Essential + HBO Max (ads), AMC+ & discovery+ included' },
    ],
    addOns: [],
    primeChannel: null,
    free: true,
    notes: 'Restructured March 2026 — the old $28 plan became Essential ($25) and Bundle+ ($33).',
  },
  {
    id: 'frndly', name: 'Frndly TV', category: 'livetv',
    color: '#21BA45', logo: 'logos/frndly.png', logoBg: 'dark',
    blurb: 'Hallmark, A&E & family channels, dirt cheap',
    tiers: [
      { id: 'basic', name: 'Basic', monthly: 8.99, annual: 83.88, notes: 'Same 50+ channels · SD · 1 stream' },
      { id: 'classic', name: 'Classic', monthly: 10.99, annual: 95.88, notes: 'HD + 3-month DVR · 2 streams' },
      { id: 'premium', name: 'Premium', monthly: 12.99, annual: 119.88, notes: 'HD + 9-month DVR · 4 streams' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'Every tier gets the same channels — you pay up for HD, DVR & streams. Annual billing is $2–3/mo cheaper.',
  },

  /* ───────────────────── Movie & Premium Channels ───────────────────── */

  {
    id: 'starz', name: 'Starz', category: 'premium',
    color: '#000000', logo: 'logos/starz.svg', logoBg: 'light',
    blurb: 'Outlander, Power & movies',
    tiers: [
      { id: 'monthly', name: 'Monthly', monthly: 11.99, annual: null, notes: 'No ads · 4 streams · downloads' },
      { id: 'annual', name: 'Annual', monthly: null, annual: 69.99, notes: 'Works out to ~$5.83/mo' },
    ],
    addOns: [],
    primeChannel: { monthly: 11.99, notes: 'Frequent $0.99–2.99/mo promos on Prime.' },
    notes: 'Raised to $11.99 in June 2026 — but nobody should pay full price; intro deals run constantly.',
  },
  {
    id: 'amc-plus', name: 'AMC+', category: 'premium',
    color: '#0C7B93', logo: 'logos/amc-plus.png', logoBg: 'light',
    blurb: 'Walking Dead universe, Anne Rice, IFC films',
    tiers: [
      { id: 'ads', name: 'With Ads', monthly: 7.99, annual: null, notes: 'Includes Shudder & Sundance Now content · ads' },
      { id: 'ad-free', name: 'Ad-Free', monthly: 10.99, annual: 109.99, notes: 'No ads · downloads' },
    ],
    addOns: [],
    primeChannel: { monthly: 10.99, notes: 'Ad-free $10.99, same as direct. A $7.99 with-ads version is on Prime too.' },
    notes: 'Raised prices Feb 2026. Prime and direct cost the same now. Also in Prime’s $29.99 five-channel bundle.',
  },
  {
    id: 'mgm-plus', name: 'MGM+', category: 'premium',
    color: '#D4AF37', logo: 'logos/mgm-plus.svg', logoBg: 'light',
    blurb: 'MGM movies & originals',
    tiers: [
      { id: 'monthly', name: 'Monthly', monthly: 7.99, annual: null, notes: 'No ads' },
      { id: 'annual', name: 'Annual', monthly: null, annual: 61.99, notes: 'Works out to ~$5.17/mo' },
    ],
    addOns: [],
    primeChannel: { monthly: 7.99, notes: 'Same $7.99 as direct; $61.99/yr option too.' },
    notes: 'Owned by Amazon. Same price direct or through Prime now, so pick whichever’s easier to cancel. Also in Prime’s $29.99 five-channel bundle.',
  },
  {
    id: 'shudder', name: 'Shudder', category: 'premium',
    color: '#E31B23', logo: 'logos/shudder.svg', logoBg: 'light',
    blurb: 'All horror, all the time',
    tiers: [
      { id: 'ads', name: 'With Ads', monthly: 7.99, annual: null, notes: 'New ad-supported tier (2026)' },
      { id: 'ad-free', name: 'Ad-Free', monthly: 9.99, annual: 99.99, notes: 'No ads · downloads' },
    ],
    addOns: [],
    primeChannel: { monthly: 9.99, notes: '' },
    notes: 'Also included with AMC+ — if we have AMC+, we don’t need this separately.',
  },
  {
    id: 'britbox', name: 'BritBox', category: 'premium',
    color: '#0E5A8A', logo: 'logos/britbox.png', logoBg: 'light',
    blurb: 'British TV from BBC & ITV',
    tiers: [
      { id: 'standard', name: 'Standard', monthly: 10.99, annual: 109.99, notes: 'No ads · Full HD · 2 streams' },
      { id: 'premier', name: 'Premier (annual only)', monthly: null, annual: 149.99, notes: '4K · 4 streams · early access · BBC Select' },
    ],
    addOns: [],
    primeChannel: { monthly: 10.99, notes: '' },
    notes: 'First big price jump Sept 2025 ($8.99 → $10.99).',
  },
  {
    id: 'acorn-tv', name: 'Acorn TV', category: 'premium',
    color: '#67A62D', logo: 'logos/acorn-tv.png', logoBg: 'light',
    blurb: 'British & international mysteries',
    tiers: [
      { id: 'monthly', name: 'Monthly', monthly: 9.99, annual: null, notes: 'No ads' },
      { id: 'annual', name: 'Annual', monthly: null, annual: 99.99, notes: '12 months for the price of 10' },
    ],
    addOns: [],
    primeChannel: { monthly: 9.99, notes: '' },
    notes: 'A dollar-a-year hike habit: $7.99 → $8.99 (2025) → $9.99 (2026).',
  },
  {
    id: 'criterion', name: 'Criterion Channel', category: 'premium',
    color: '#1A1C20', logo: 'logos/criterion.svg', logoBg: 'light',
    blurb: 'Classic & arthouse cinema',
    tiers: [
      { id: 'monthly', name: 'Criterion Channel', monthly: 10.99, annual: 99.99, notes: 'No ads' },
    ],
    addOns: [],
    primeChannel: null,
    notes: '',
  },
  {
    id: 'mubi', name: 'MUBI', category: 'premium',
    color: '#001FA7', logo: 'logos/mubi.svg', logoBg: 'light',
    blurb: 'Curated indie & festival films',
    tiers: [
      { id: 'monthly', name: 'Monthly', monthly: 14.99, annual: 119.88, notes: 'No ads · hand-picked lineup' },
      { id: 'student', name: 'Student', monthly: 9.99, annual: null, student: true, notes: 'Verified students' },
    ],
    addOns: [],
    primeChannel: { monthly: 14.99, notes: 'Films only — no editorial extras.' },
    notes: '',
  },

  /* ───────────────────────────── Sports ───────────────────────────── */

  {
    id: 'espn', name: 'ESPN', category: 'sports',
    color: '#D00000', logo: 'logos/espn.svg', logoBg: 'light',
    blurb: 'The full ESPN firehose, no cable needed',
    tiers: [
      { id: 'unlimited', name: 'ESPN Unlimited', monthly: 31.99, annual: 319.99, notes: 'Every ESPN network live + all ESPN+ content · 4K' },
      { id: 'select', name: 'ESPN Select', monthly: 13.99, annual: 139.99, notes: 'The old ESPN+ tier — no linear ESPN channels' },
    ],
    addOns: [
      { name: 'NFL+ Premium add-on', monthly: 10, notes: 'On top of ESPN Unlimited' },
    ],
    primeChannel: null,
    notes: 'Full ESPN app launched Aug 2025 — no cable login needed, and it now sells MLB.TV too. Select went up $1 in Aug 2026. Bundles: + Disney+/Hulu $35.99, + Fox One $39.99.',
  },
  {
    id: 'nfl-plus', name: 'NFL+', category: 'sports',
    color: '#013369', logo: 'logos/nfl-plus.svg', logoBg: 'light',
    blurb: 'Live local & primetime NFL on your phone',
    tiers: [
      { id: 'base', name: 'NFL+', monthly: 6.99, annual: 49.99, notes: 'Phone/tablet live games · replays' },
      { id: 'premium', name: 'NFL+ Premium', monthly: 14.99, annual: 99.99, notes: 'All-22 film + full game replays' },
    ],
    addOns: [],
    primeChannel: null,
    notes: '',
  },
  {
    id: 'mlb-tv', name: 'MLB.TV', category: 'sports',
    color: '#041E42', logo: 'logos/mlb-tv.svg', logoBg: 'light',
    blurb: 'Every out-of-market MLB game',
    tiers: [
      { id: 'season', name: 'All Teams (full season)', monthly: null, annual: 149.99, notes: 'Out-of-market games · $134.99 for ESPN Unlimited subs' },
      { id: 'monthly', name: 'All Teams (monthly)', monthly: 29.99, annual: null, notes: 'Same thing, month to month' },
    ],
    addOns: [],
    primeChannel: { monthly: 29.99, notes: 'Unconfirmed since ESPN took over MLB.TV in 2026 — check Amazon before counting on it.' },
    notes: 'ESPN runs MLB.TV now — buy it as an add-on in the ESPN app. Regular season price is $149.99 (the $139.99 was a 2026 in-season cut); 2027 pricing isn’t out yet.',
  },
  {
    id: 'nba-league-pass', name: 'NBA League Pass', category: 'sports',
    color: '#1D428A', logo: 'logos/nba-league-pass.svg', logoBg: 'light',
    blurb: 'Out-of-market NBA games',
    tiers: [
      { id: 'standard', name: 'League Pass', monthly: 16.99, annual: 109.99, notes: 'With ads · all out-of-market games + NBA TV' },
      { id: 'premium', name: 'League Pass Premium', monthly: 24.99, annual: 159.99, notes: 'No ad breaks · 3 streams · downloads' },
    ],
    addOns: [
      { name: 'Team Pass', monthly: 13.99, notes: 'Just one team — $89.99/season' },
    ],
    primeChannel: { monthly: 16.99, notes: 'All League Pass tiers sold through Prime now (new NBA–Amazon deal).' },
    notes: '2026–27 prices held flat from last season.',
  },
  {
    id: 'dazn', name: 'DAZN', category: 'sports',
    color: '#0B0B0B', logo: 'logos/dazn.svg', logoBg: 'light',
    blurb: 'Boxing & global sports',
    tiers: [
      { id: 'flexible', name: 'Monthly (Flex)', monthly: 34.99, annual: null, notes: 'Cancel anytime' },
      { id: 'annual', name: 'Annual', monthly: 24.99, annual: 249.99, notes: '$24.99/mo on a 12-month term, or $249.99 upfront' },
      { id: 'ultimate', name: 'Ultimate', monthly: 49.99, annual: 449.99, notes: 'Includes ~12 PPV boxing events a year' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'Scooped up PBC, Golden Boy, Top Rank & Matchroom boxing — and priced accordingly.',
  },

  /* ─────────────────────── Anime & International ─────────────────────── */

  {
    id: 'crunchyroll', name: 'Crunchyroll', category: 'anime',
    color: '#F47521', logo: 'logos/crunchyroll.png', logoBg: 'light',
    blurb: 'The anime motherlode',
    tiers: [
      { id: 'fan', name: 'Fan', monthly: 9.99, annual: 99.99, notes: 'Ad-free + simulcasts · 1 stream' },
      { id: 'mega-fan', name: 'Mega Fan', monthly: 13.99, annual: 139.99, notes: '4 streams + offline + Game Vault' },
      { id: 'ultimate', name: 'Ultimate Fan', monthly: 17.99, annual: 179.99, notes: '6 streams + merch perks' },
    ],
    addOns: [],
    primeChannel: { monthly: 9.99, notes: 'Fan ($9.99) and Mega Fan ($13.99) tiers via Prime.' },
    notes: 'Killed its free tier Dec 2025, then raised every plan $2 in Feb 2026.',
  },
  {
    id: 'hidive', name: 'HIDIVE', category: 'anime',
    color: '#00AEEF', logo: 'logos/hidive.svg', logoBg: 'light',
    blurb: 'Niche & simulcast anime',
    tiers: [
      { id: 'monthly', name: 'HIDIVE', monthly: 7.99, annual: 79.99, notes: 'No ads · simulcasts & dubs · 2 streams' },
    ],
    addOns: [],
    primeChannel: { monthly: 6.99, notes: 'Still $6.99 via Prime — cheaper than direct since the July 2026 hike.' },
    notes: '',
  },
  {
    id: 'vix', name: 'ViX', category: 'anime',
    color: '#FF4E00', logo: 'logos/vix.svg', logoBg: 'light',
    blurb: 'Spanish-language TV, movies & fútbol',
    tiers: [
      { id: 'free', name: 'ViX Gratis', monthly: 0, annual: null, notes: 'Free with ads · no card needed' },
      { id: 'premium-ads', name: 'Premium (with ads)', monthly: 6.99, annual: 54.99, notes: 'Light ads · live Liga MX & soccer' },
      { id: 'premium-no-ads', name: 'Premium (no ads)', monthly: 10.99, annual: 84.99, notes: 'Ad-free on demand' },
    ],
    addOns: [],
    primeChannel: { monthly: 8.99, notes: '' },
    free: true,
    notes: '',
  },

  /* ───────────────────────────── Specialty ───────────────────────────── */

  {
    id: 'discovery-plus', name: 'Discovery+', category: 'specialty',
    color: '#2175FF', logo: 'logos/discovery-plus.svg', logoBg: 'light',
    blurb: 'HGTV, Food Network, true crime',
    tiers: [
      { id: 'ads', name: 'With Ads', monthly: 6.99, annual: null, notes: 'Ads' },
      { id: 'ad-free', name: 'Ad-Free', monthly: 11.99, annual: null, notes: 'No ads · downloads' },
    ],
    addOns: [],
    primeChannel: { monthly: 11.99, notes: 'Ad-free channel; the with-ads version is on Prime too. Assumed to match the Oct 2026 direct hike — check your Amazon bill.' },
    notes: 'Raised prices Oct 13, 2026 (existing subscribers from Nov 12), a week after Paramount Skydance bought Warner Bros. Discovery. Most of this library also lives inside HBO Max.',
  },
  {
    id: 'hallmark-plus', name: 'Hallmark+', category: 'specialty',
    color: '#5C2D91', logo: 'logos/hallmark-plus.svg', logoBg: 'light',
    blurb: 'Hallmark movies & series',
    tiers: [
      { id: 'monthly', name: 'Hallmark+', monthly: 8.99, annual: 79.99, notes: 'No ads + Hallmark card & Gold Crown perks' },
    ],
    addOns: [],
    primeChannel: { monthly: 8.99, notes: 'Also $79.99/yr on Prime.' },
    notes: 'Went up to $8.99/mo on Sept 16, 2026 — the $79.99 annual plan didn’t change, so that’s the better deal now.',
  },
  {
    id: 'pure-flix', name: 'Great American Pure Flix', category: 'specialty',
    color: '#0B2C5C', logo: '', logoBg: 'dark',   // no logo file yet — shows initials
    blurb: 'Faith & family movies, series and Great American originals',
    tiers: [
      { id: 'monthly', name: 'Great American Pure Flix', monthly: 9.99, annual: 89.99, notes: 'No ads · family-friendly movies & series' },
      { id: 'premium', name: 'Premium', monthly: 14.99, annual: 149.99, notes: 'Same library + premieres, live star chats & behind-the-scenes' },
    ],
    addOns: [],
    primeChannel: { monthly: 9.99, notes: 'Same price as the Prime Video Channel.' },
    notes: 'Pure Flix merged with Great American Media in 2024 — same service, longer name.',
  },
  {
    id: 'pbs-kids', name: 'PBS KIDS', category: 'specialty',
    color: '#2638C4', logo: 'logos/pbs.svg', logoBg: 'light',
    blurb: 'Daniel Tiger, Wild Kratts & the whole PBS KIDS library, ad-free',
    tiers: [
      { id: 'monthly', name: 'PBS KIDS', monthly: 4.99, annual: 49.99, notes: 'Full PBS KIDS library · no ads · downloads' },
    ],
    addOns: [],
    primeChannel: { monthly: 4.99, notes: 'Sold as an Amazon Prime Video Channel.' },
    notes: 'The free PBS KIDS app has a rotating selection; the channel unlocks the full back catalog.',
  },
  {
    id: 'bet-plus', name: 'BET+', category: 'specialty',
    color: '#F7C548', logo: 'logos/bet-plus.png', logoBg: 'light',
    blurb: 'Shut down 2026 — the shows now live in Paramount+',
    tiers: [
      { id: 'essential', name: 'Essential (with ads) — closed', monthly: 5.99, annual: 54.99, notes: 'No longer sold · last price before shutdown' },
      { id: 'premium', name: 'Premium — closed', monthly: 10.99, annual: 104.99, notes: 'No longer sold · last price before shutdown' },
    ],
    addOns: [],
    primeChannel: null,
    notes: 'BET+ shut down in summer 2026 — all the shows moved to a BET hub inside Paramount+. If we still show a charge for it, cancel it.',
  },
  {
    id: 'fox-one', name: 'Fox One', category: 'specialty',
    color: '#000000', logo: 'logos/fox-one.svg', logoBg: 'light',
    blurb: 'Fox network, Fox News & Fox Sports live',
    tiers: [
      { id: 'monthly', name: 'Fox One', monthly: 19.99, annual: 199.99, notes: 'Live Fox network, Fox News, FS1/FS2, Big Ten + your local Fox' },
    ],
    addOns: [
      { name: 'Fox One + Fox Nation bundle', monthly: 24.99, notes: 'Both Fox streamers together' },
      { name: 'Fox One + ESPN Unlimited bundle', monthly: 39.99, notes: 'The two sports giants, ~$12/mo off' },
    ],
    primeChannel: { monthly: 19.99, notes: 'On Prime Video Channels since launch day.' },
    notes: 'Launched August 2025.',
  },
  {
    id: 'fox-nation', name: 'Fox Nation', category: 'specialty',
    color: '#C20017', logo: 'logos/fox-nation.svg', logoBg: 'light',
    blurb: 'Fox News originals & documentaries',
    tiers: [
      { id: 'monthly', name: 'Fox Nation', monthly: 9.99, annual: 71.88, notes: 'Fox News originals · frequent ~$35–48/yr promos' },
    ],
    addOns: [],
    primeChannel: { monthly: 9.99, notes: 'Joined Prime Video Channels Feb 2026.' },
    notes: 'Bundles with Fox One for $24.99/mo.',
  },
  {
    id: 'curiosity-stream', name: 'Curiosity Stream', category: 'specialty',
    color: '#FFB301', logo: 'logos/curiosity-stream.svg', logoBg: 'light',
    blurb: 'Documentaries for days',
    tiers: [
      { id: 'standard', name: 'Standard', monthly: 5.99, annual: 49.99, notes: '4K documentaries · no ads' },
      { id: 'smart-bundle', name: 'Smart Bundle', monthly: 11.99, annual: 79.99, notes: '+ Tastemade, Da Vinci & other partner services' },
    ],
    addOns: [],
    primeChannel: { monthly: 5.99, notes: '' },
    notes: '',
  },

  /* ─────────────────── Memberships that include streaming ─────────────────── */

  {
    // Walmart's own pages (Dec 2026): $98/yr; each membership picks one
    // ad-supported service — Peacock Premium or Paramount+ Essential — and can
    // switch every 90 days. The monthly price isn't on walmart.com/plus; $12.95
    // is from guides (it matches the half-price $6.47 assistance rate).
    id: 'walmart-plus', name: 'Walmart+', category: 'perks',
    color: '#0071DC', logo: null,
    blurb: 'Comes with Peacock Premium or Paramount+ Essential',
    tiers: [{ id: 'member', name: 'Walmart+', monthly: 12.95, annual: 98, notes: 'Free delivery ($35 min) & gas savings · plus one streaming pick' }],
    addOns: [{ name: 'Walmart+ & Sam’s Club Plus', monthly: null, notes: 'Both memberships for $120/yr (Oct 2026)' }],
    primeChannel: null,
    // The free streaming pick. covers = plans of that service the pick fully
    // replaces (it's the ad-supported plan, so anything above it is a step down).
    perks: {
      label: 'Free streaming pick',
      choices: [
        { id: 'peacock', label: 'Peacock Premium (with ads)', covers: ['select', 'premium'] },
        { id: 'paramount-plus', label: 'Paramount+ Essential (with ads)', covers: ['essential'] },
      ],
      note: 'Pick one; switch every 90 days on walmart.com.',
    },
    notes: 'The streaming pick is its own Peacock or Paramount+ login — set up through walmart.com/plus. Walmart+ & Sam’s Club Plus together: $120/yr since Oct 2026.',
  },

  /* ───────────────────────────── Free with Ads ───────────────────────────── */

  {
    // Vudu was renamed Fandango at Home in 2024. No subscription: it's a store
    // for buying and renting movies, and those purchases are what matter here.
    id: 'fandango-at-home', name: 'Fandango at Home', category: 'free',
    color: '#F15500', logo: null,
    blurb: 'Formerly Vudu — Danny’s library of bought movies',
    tiers: [{ id: 'free', name: 'Free account', monthly: 0, annual: null, notes: 'No subscription · buy or rent movies & shows · free-with-ads section' }],
    addOns: [], primeChannel: null, free: true,
    notes: 'Bought movies stay on the account forever. Link it to Movies Anywhere (free) and most of them — Disney, Universal, Sony, Warner Bros. and Lionsgate — also show up in Prime Video, Apple TV and Google/YouTube. Paramount titles stay Fandango-only.',
  },
  {
    id: 'tubi', name: 'Tubi', category: 'free',
    color: '#7408FF', logo: 'logos/tubi.svg', logoBg: 'light',
    blurb: 'Huge free library, surprisingly good',
    tiers: [{ id: 'free', name: 'Free', monthly: 0, annual: null, notes: 'Ad-supported · no account needed' }],
    addOns: [], primeChannel: null, free: true, notes: '',
  },
  {
    id: 'pluto-tv', name: 'Pluto TV', category: 'free',
    color: '#F5A623', logo: 'logos/pluto-tv.svg', logoBg: 'light',
    blurb: 'Free live channels & on-demand',
    tiers: [{ id: 'free', name: 'Free', monthly: 0, annual: null, notes: 'Ad-supported live "channels"' }],
    addOns: [], primeChannel: null, free: true, notes: '',
  },
  {
    id: 'roku-channel', name: 'The Roku Channel', category: 'free',
    color: '#662D91', logo: 'logos/roku-channel.svg', logoBg: 'light',
    blurb: "Roku's free movies & live TV",
    tiers: [{ id: 'free', name: 'Free', monthly: 0, annual: null, notes: 'Ad-supported · works without a Roku' }],
    addOns: [], primeChannel: null, free: true, notes: '',
  },
  {
    id: 'plex', name: 'Plex', category: 'free',
    color: '#EBAF00', logo: 'logos/plex.svg', logoBg: 'light',
    blurb: 'Free movies + your own media server',
    tiers: [{ id: 'free', name: 'Free', monthly: 0, annual: null, notes: 'Ad-supported streaming + personal media' }],
    addOns: [
      { name: 'Plex Pass', monthly: 6.99, notes: 'Power features for personal media · $69.99/yr' },
      { name: 'Remote Watch Pass', monthly: 2.99, notes: 'Just remote streaming of your own media · $29.99/yr' },
    ],
    primeChannel: null, free: true,
    notes: 'Free streaming is unchanged, but remote-streaming your own media now needs a pass.',
  },
  {
    id: 'pbs', name: 'PBS / Passport', category: 'free',
    color: '#2638C4', logo: 'logos/pbs.svg', logoBg: 'light',
    blurb: 'PBS shows free; Passport with a $5/mo donation',
    tiers: [
      { id: 'free', name: 'PBS App', monthly: 0, annual: null, notes: 'Free recent episodes' },
      { id: 'passport', name: 'PBS Passport', monthly: 5, annual: 60, notes: 'Full archive — station donation (usually $5/mo; some stations now ask more)' },
    ],
    addOns: [], primeChannel: null, free: true, notes: '',
  },
  {
    id: 'kanopy', name: 'Kanopy', category: 'free',
    color: '#F96F16', logo: 'logos/kanopy.png', logoBg: 'light',
    blurb: 'Free films with your library card',
    tiers: [{ id: 'free', name: 'Free', monthly: 0, annual: null, notes: 'Via participating library card' }],
    addOns: [], primeChannel: null, free: true, notes: '',
  },
  {
    id: 'cw', name: 'The CW', category: 'free',
    color: '#FF7500', logo: 'logos/cw.svg', logoBg: 'light',
    blurb: 'Free next-day CW shows & sports',
    tiers: [{ id: 'free', name: 'Free', monthly: 0, annual: null, notes: 'Ad-supported · no login' }],
    addOns: [], primeChannel: null, free: true, notes: '',
  },
];

// Shown on the Family tab — the bundles worth knowing about before paying rack rate.
export const BUNDLE_NOTES = [
  { name: 'Disney+ & Hulu Duo (with ads)', monthly: 12.99, notes: 'Both with ads — just 50¢ more than Disney+ alone' },
  { name: 'Disney+ & Hulu Duo Premium', monthly: 21.99, notes: 'Both ad-free' },
  { name: 'Disney+, Hulu & ESPN Select Trio (ads)', monthly: 21.99, notes: 'All three with ads' },
  { name: 'Disney+, Hulu & ESPN Select Trio Premium', monthly: 32.99, notes: 'Disney+ & Hulu ad-free' },
  { name: 'Disney+, Hulu & ESPN Unlimited', monthly: 35.99, notes: 'Full ESPN — ~$57/mo bought separately' },
  { name: 'Disney+, Hulu & ESPN Unlimited Premium', monthly: 44.99, notes: 'Same, with Disney+ & Hulu ad-free' },
  { name: 'Disney+, Hulu & HBO Max (with ads)', monthly: 21.99, notes: 'Saves ~$14/mo vs. separate' },
  { name: 'Disney+, Hulu & HBO Max (no ads)', monthly: 34.99, notes: 'Saves ~$26/mo vs. separate' },
  { name: 'Apple TV + Peacock', monthly: 17.99, notes: 'Direct from Apple or Peacock · $22.99 with Peacock Premium Plus' },
  { name: 'Prime Video five-channel bundle', monthly: 29.99, notes: 'STARZ, AMC+, BritBox, MGM+ & PBS Masterpiece on the Amazon account (since Sept 2026)' },
  { name: 'ESPN Unlimited + Fox One', monthly: 39.99, notes: 'Nearly every live sport, no cable — ~$12/mo off' },
  { name: 'Walmart+ (Paramount+ or Peacock included)', monthly: 12.95, notes: 'Membership includes your pick of Paramount+ Essential or Peacock Premium' },
];

/* ─────────────────────── Sharing between homes ─────────────────────── */
// How each service behaves in practice when a second house uses the login
// (researched Dec 2026 from help pages, news and user reports — not the
// terms of service). level: 'open' = no home check, only the stream limit;
// 'hassle' = works, with a catch; 'home' = other houses get blocked.
// Anything not listed is 'open'. Through Prime Video Channels, Amazon's
// rules apply instead, and Amazon has no home check.
export const SHARING_DEFAULT = { level: 'open', note: 'No home check — every house can use it. Only the stream limit matters.' };

export const SHARING = {
  'netflix': { level: 'home', note: 'TVs outside the main home get blocked. A code from the owner’s email only buys a few days, and casting from a phone no longer works. Extra Member is $7.99–9.99/mo.' },
  'prime-video': { level: 'open', note: 'No home check. 4 streams at once on plain Prime (5 with Ultra), and no more than 2 on the same show.' },
  'disney-plus': { level: 'home', note: 'Home checks are being rolled out gradually — some TVs get “Update Household” prompts, and accepting one can lock out the old home. Extra Member is $6.99–9.99/mo.' },
  'hulu': { level: 'hassle', note: 'Same rules as Disney+ on paper, but few reports of it blocking yet. Expect Disney+ behavior once the apps finish merging.' },
  'hbo-max': { level: 'home', note: 'Other homes get a “Home or Traveling?” prompt that only works a few times. Through Prime there’s no check.' },
  'youtube-premium': { level: 'hassle', note: 'The Family plan is meant for one home — Google checks members’ location now and then.' },
  'youtube-tv': { level: 'hassle', note: 'National channels work anywhere. Locals switch to the viewer’s city, and a TV in another house needs a phone check at tv.youtube.com/verify.' },
  'hulu-live': { level: 'home', note: 'TVs outside the home don’t work at all. Phones work if they check in at home every 30 days.' },
  'fubo': { level: 'home', note: 'TVs can only stream from one location at a time.' },
  'directv-stream': { level: 'hassle', note: 'At most 2 TVs outside the main home at once.' },
  'dazn': { level: 'home', note: 'Standard plans only work on one home network. Ultimate allows 2 locations.' },
  'nba-league-pass': { level: 'hassle', note: 'Standard is 1 stream, so one house at a time. Premium allows 3.' },
  'mubi': { level: 'hassle', note: '1 stream at a time, so one house at a time.' },
  'crunchyroll': { level: 'hassle', note: 'Fan tier is 1 stream; Mega Fan allows 4.' },
  'fandango-at-home': { level: 'open', note: 'A movie library, not a subscription — no home check that we know of. Sign in to the Fandango at Home app with the owner’s login. Or link it to Movies Anywhere, and Movies Anywhere to the family Amazon account, so most of the movies show up right in Prime Video.' },
  'walmart-plus': { level: 'open', note: 'The free pick is a regular Peacock or Paramount+ login, so it works in every home. Walmart+’s shopping perks are for one household.' },
  'espn': { level: 'open', note: 'No home check today. Disney already enforces on Disney+, so this could tighten next.' },
};

/* ─────────────────────── Streams at once ─────────────────────── */
// How many screens can play at the same time on one account (filled from
// research, Dec 2026). count = default; by = per-tier counts; note = the
// catch, in plain words. Missing = we don't know, and the app says nothing.
// unconfirmed = only reviews/guides give the number (the app says so).
// Sources: each service's own help page unless marked unconfirmed — see the
// research notes in the README.
export const STREAMS = {
  'netflix':        { by: { ads: 2, standard: 2, premium: 4 }, note: 'Extra Members get their own 1 screen.' },
  'prime-video':    { count: 4, note: '5 with Ultra. No more than 2 on the same title. Channels bought through Prime share these. (An older Amazon page still says 3.)' },
  'disney-plus':    { count: 4, note: 'Hulu shows watched inside Disney+ play on 2 at most. Extra Members get their own 1 screen.' },
  'hulu':           { count: 2, note: 'That’s Disney’s number for Hulu shows (Hulu now lives inside Disney+); Hulu’s own pages no longer state one.' },
  'hulu-live':      { count: 2, note: 'The Unlimited Screens add-on makes it unlimited at home, 3 away.' },
  'hbo-max':        { by: { basic: 2, standard: 2, premium: 4 }, note: 'Live sports: 2 at most.' },
  'paramount-plus': { count: 3 },
  'peacock':        { count: 3 },
  'apple-tv':       { count: 6, note: 'A few titles allow fewer.' },
  'youtube-tv':     { count: 3, note: 'Family-group members draw from the same 3. 4K Plus makes it unlimited on home Wi-Fi, 3 away.' },
  'sling':          { by: { orange: 1, essentials: 1, blue: 3, select: 3, combo: 4, 'essentials-select': 4 },
                      tierNotes: { combo: 'Only 1 of them can be on the ESPN/Disney-type channels.', 'essentials-select': 'Only 1 of them can be on the ESPN/Disney-type channels.' } },
  'fubo':           { count: 10, by: { latino: 2 }, tierNotes: { 'sports-news': 'On home Wi-Fi, plus 3 away. TVs stream from one place at a time.', pro: 'On home Wi-Fi, plus 3 away. TVs stream from one place at a time.', elite: 'On home Wi-Fi, plus 3 away. TVs stream from one place at a time.' } },
  'directv-stream': { count: Infinity, note: 'On home Wi-Fi; 3 away (no more than 2 of them TVs). Fox channels: 3 total.' },
  'philo':          { count: 3 },
  'frndly':         { by: { basic: 1, classic: 2, premium: 4 }, unconfirmedTiers: ['basic'] },
  'starz':          { count: 4 },
  'amc-plus':       { count: 5, unconfirmed: true },
  'mgm-plus':       { count: 4, unconfirmed: true },
  'shudder':        { count: 4 },
  'britbox':        { by: { standard: 2, premier: 4 }, unconfirmed: true },
  'acorn-tv':       { count: 4, unconfirmed: true },
  'criterion':      { count: 3 },
  'mubi':           { count: 2 },
  'espn':           { count: 3, note: 'Some extras like pay-per-view allow 2.' },
  'nfl-plus':       { count: 3 },
  'mlb-tv':         { count: 3, unconfirmed: true },
  'nba-league-pass':{ by: { standard: 1, premium: 3 } },
  'dazn':           { by: { flexible: 1, annual: 2, ultimate: 5 }, unconfirmedTiers: ['ultimate'],
                      tierNotes: { flexible: 'On one home internet connection.', ultimate: 'In up to 2 places.' } },
  'crunchyroll':    { by: { fan: 1, 'mega-fan': 4, ultimate: 6 } },
  'hidive':         { count: 2 },
  'vix':            { by: { 'premium-ads': 2, 'premium-no-ads': 4 } },
  'discovery-plus': { count: 4 },
  'hallmark-plus':  { count: 2 },
  'pure-flix':      { count: 5, note: 'A few titles allow 3.' },
  'fox-one':        { count: 3, unconfirmed: true },
  'walmart-plus':   { note: 'The free pick uses that service’s own limit — Peacock and Paramount+ are 3 at once each.' },
  'fandango-at-home': { note: 'Fandango doesn’t publish a limit. Older user reports say the same movie won’t play on 2 screens at once.' },
  'pbs':            { note: 'PBS doesn’t publish a limit.' },
  'plex':           { note: 'No fixed limit — it depends on the owner’s computer and internet.' },
};

// Watching a service as a Prime Video Channel. Amazon: channel streams come
// out of the Prime account's one pool, and some channels can be stricter
// (Amazon doesn't say which). Amazon's older usage page still says 3.
export const PRIME_CHANNEL_STREAMS = {
  default: { count: 4, text: 'Shares the family Prime’s 4 at once with everything else on that login. Some channels can be stricter; Amazon doesn’t say which.' },
};

// Amazon's Prime Video limits (aboutamazon.com, April 2026).
export const PRIME_STREAMS = { standard: 4, ultra: 5, sameTitle: 2, ultraPrice: 4.99 };

/* ───────────────────────── Overlap rules ───────────────────────── */
// Plans that already include another service. Only counts within one home,
// because the bigger plan is itself locked to a home.
// tiers: null = any tier.
export const INCLUDES = [
  { by: 'hulu-live', byTiers: null,
    covers: [{ id: 'hulu', tiers: null }, { id: 'disney-plus', tiers: null }, { id: 'espn', tiers: ['select'] }],
    note: 'Hulu + Live TV already comes with Hulu, Disney+ and ESPN Select.' },
  { by: 'directv-stream', byTiers: ['entertainment', 'choice', 'ultimate', 'premier', 'mysports'],
    covers: [{ id: 'espn', tiers: null }],
    note: 'That DIRECTV package already includes ESPN Unlimited.' },
  { by: 'directv-stream', byTiers: ['myentertainment'],
    covers: [{ id: 'disney-plus', tiers: ['basic'] }, { id: 'hulu', tiers: ['ads'] }, { id: 'hbo-max', tiers: ['basic'] }],
    note: 'MyEntertainment includes the ad plans of Disney+, Hulu and HBO Max.' },
  { by: 'directv-stream', byTiers: ['mykids'],
    covers: [{ id: 'disney-plus', tiers: ['basic'] }],
    note: 'MyKids includes Disney+ Basic.' },
];

// Bundles the Save tab can price against what we pay separately.
// scope 'home' = the bundle is one account under home checks (Disney's), so
//   only services in the same home combine. 'family' = no home check.
// via 'prime' = the pieces must be Prime Video Channels; otherwise they must
//   be billed direct. min = how many of `needs` it takes (default: all).
export const BUNDLES = [
  { name: 'Disney+ & Hulu Duo (with ads)', monthly: 12.99, scope: 'home',
    needs: [{ id: 'disney-plus', tiers: ['basic'] }, { id: 'hulu', tiers: ['ads'] }] },
  { name: 'Disney+ & Hulu Duo Premium', monthly: 21.99, scope: 'home',
    needs: [{ id: 'disney-plus' }, { id: 'hulu' }] },
  { name: 'Disney+, Hulu & ESPN Select Trio', monthly: 21.99, scope: 'home',
    needs: [{ id: 'disney-plus', tiers: ['basic'] }, { id: 'hulu', tiers: ['ads'] }, { id: 'espn', tiers: ['select'] }] },
  { name: 'Disney+, Hulu & ESPN Select Trio Premium', monthly: 32.99, scope: 'home',
    needs: [{ id: 'disney-plus' }, { id: 'hulu' }, { id: 'espn', tiers: ['select'] }] },
  { name: 'Disney+, Hulu & ESPN Unlimited', monthly: 35.99, scope: 'home',
    needs: [{ id: 'disney-plus', tiers: ['basic'] }, { id: 'hulu', tiers: ['ads'] }, { id: 'espn', tiers: ['unlimited'] }] },
  { name: 'Disney+, Hulu & ESPN Unlimited Premium', monthly: 44.99, scope: 'home',
    needs: [{ id: 'disney-plus' }, { id: 'hulu' }, { id: 'espn', tiers: ['unlimited'] }] },
  { name: 'Disney+, Hulu & HBO Max (with ads)', monthly: 21.99, scope: 'home',
    needs: [{ id: 'disney-plus', tiers: ['basic'] }, { id: 'hulu', tiers: ['ads'] }, { id: 'hbo-max', tiers: ['basic'] }] },
  { name: 'Disney+, Hulu & HBO Max (no ads)', monthly: 34.99, scope: 'home',
    needs: [{ id: 'disney-plus' }, { id: 'hulu' }, { id: 'hbo-max' }] },
  { name: 'Apple TV + Peacock', monthly: 17.99, scope: 'family', anyBilling: true,
    note: 'Bought direct from Apple or Peacock. Neither checks homes, so it still works everywhere.',
    needs: [{ id: 'apple-tv' }, { id: 'peacock', tiers: ['select', 'premium'] }] },
  { name: 'Apple TV + Peacock Premium Plus', monthly: 22.99, scope: 'family', anyBilling: true,
    note: 'Bought direct from Apple or Peacock. Neither checks homes, so it still works everywhere.',
    needs: [{ id: 'apple-tv' }, { id: 'peacock' }] },
  { name: 'ESPN Unlimited + Fox One', monthly: 39.99, scope: 'family', anyBilling: true,
    needs: [{ id: 'espn', tiers: ['unlimited'] }, { id: 'fox-one' }] },
  { name: 'Prime Video five-channel bundle', monthly: 29.99, scope: 'family', via: 'prime', min: 3,
    needs: [{ id: 'starz' }, { id: 'amc-plus' }, { id: 'britbox' }, { id: 'mgm-plus' }],
    note: 'STARZ, AMC+, BritBox, MGM+ and PBS Masterpiece, all on the Amazon account.' },
];
