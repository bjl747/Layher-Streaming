// Storage layer for Layher Streaming.
//
// Two backends behind one interface:
//   • Firebase (Google sign-in + Firestore, family-wide sync) when
//     firebase-config.js has a real config.
//   • localStorage "preview mode" when it doesn't — so the app is fully
//     usable before Firebase is set up, and nothing here breaks offline.

import { firebaseConfig } from './firebase-config.js';
import { isPrimaryAdmin, normalizeEmail } from './lib.js';

const LS_KEY = 'layher-streaming/subscriptions';
const SDK = 'https://www.gstatic.com/firebasejs/12.1.0';

export async function createStore(handlers, { preview = false } = {}) {
  if (preview) return createLocalStore(handlers, null);
  if (firebaseConfig && firebaseConfig.apiKey) {
    try {
      return await createFirebaseStore(firebaseConfig, handlers);
    } catch (err) {
      console.error('Firebase failed to initialize — falling back to preview mode.', err);
      return createLocalStore(handlers, 'Firebase failed to load, running in preview mode');
    }
  }
  return createLocalStore(handlers, null);
}

/* ───────────────────────── localStorage backend ───────────────────────── */

function createLocalStore({ onAuth, onAccess, onSubs, onAllowlist, onRequests, onHomes }, warning) {
  const read = () => {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; }
    catch { return {}; }
  };
  const write = (subs) => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(subs)); }
    catch (err) { console.warn('Could not save locally', err); }
  };

  let subs = read();

  queueMicrotask(() => {
    onAuth({ name: 'Preview', email: null, photo: null });
    onAccess('ok');
    onSubs(subs);
    onAllowlist([]);
    if (onRequests) onRequests([]);
    try {
      const homes = JSON.parse(localStorage.getItem('layher-streaming/homes'));
      if (homes && onHomes) onHomes(homes);
    } catch {}
  });

  // Keep multiple open tabs in sync.
  window.addEventListener('storage', (e) => {
    if (e.key === LS_KEY) { subs = read(); onSubs(subs); }
  });

  return {
    mode: 'local',
    warning,
    projectId: null,
    async signIn() {},
    async signOutUser() {},
    async recheckAccess() {},
    async saveSubscription(id, data) {
      subs = { ...subs, [id]: { ...data, updatedAt: Date.now(), updatedBy: 'this device' } };
      write(subs);
      onSubs(subs);
    },
    async deleteSubscription(id) {
      subs = { ...subs };
      delete subs[id];
      write(subs);
      onSubs(subs);
    },
    async addFamilyEmail() { throw new Error('Family access works once Firebase is set up.'); },
    async removeFamilyEmail() { throw new Error('Family access works once Firebase is set up.'); },
    async approveRequest() { throw new Error('Family access works once Firebase is set up.'); },
    async setPerson() { throw new Error('Family access works once Firebase is set up.'); },
    // Preview mode keeps BJ's home edits on this device only.
    async saveHomes(homes) {
      try { localStorage.setItem('layher-streaming/homes', JSON.stringify({ homes })); } catch {}
      if (onHomes) onHomes({ homes });
    },
    async denyRequest() { throw new Error('Family access works once Firebase is set up.'); },
    async clearRequest() { throw new Error('Family access works once Firebase is set up.'); },
  };
}

// Turn Firebase's error codes into something a family member can act on —
// these show up during first-time setup more than anywhere else.
function explainAuthError(err) {
  switch (err && err.code) {
    case 'auth/operation-not-allowed':
      return 'Google sign-in isn’t switched on for this Firebase project yet '
           + '(Authentication → Sign-in method → Google → Enable).';
    case 'auth/unauthorized-domain':
      return 'This web address isn’t on the project’s authorized-domains list '
           + '(Authentication → Settings → Authorized domains).';
    case 'auth/network-request-failed':
      return 'Couldn’t reach Google — check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a minute and try again.';
    default:
      return `Sign-in failed${err && err.code ? ` (${err.code})` : ''} — try again.`;
  }
}

/* ─────────────────────────── Firebase backend ─────────────────────────── */

async function createFirebaseStore(config, { onAuth, onAccess, onSubs, onAllowlist, onRequests, onRequestStatus, onMe, onHomes }) {
  const [{ initializeApp }, authMod, fsMod] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const {
    getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
    getRedirectResult, onAuthStateChanged, signOut,
  } = authMod;
  const {
    getFirestore, collection, doc, setDoc, deleteDoc,
    onSnapshot, getDoc, serverTimestamp,
  } = fsMod;

  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  let unsubSubs = null;
  let unsubAllow = null;
  let unsubRequests = null;
  let unsubMine = null;    // a waiting person's own allowlist entry + request
  let unsubHomes = null;   // who lives in which home (BJ edits it)

  const stopWatches = () => {
    for (const u of [unsubSubs, unsubAllow, unsubRequests, unsubMine, unsubHomes]) if (u) u();
    unsubSubs = unsubAllow = unsubRequests = unsubMine = unsubHomes = null;
  };

  const startWatches = () => {
    stopWatches();
    unsubSubs = onSnapshot(
      collection(db, 'subscriptions'),
      (snap) => {
        const subs = {};
        snap.forEach((d) => { subs[d.id] = d.data(); });
        onSubs(subs);
      },
      (err) => {
        console.error('subscriptions watch failed', err);
        onAccess(err.code === 'permission-denied' ? 'pending' : 'error');
      }
    );
    unsubHomes = onSnapshot(
      doc(db, 'settings', 'homes'),
      (snap) => { if (onHomes) onHomes(snap.exists() ? snap.data() : null); },
      (err) => console.warn('homes watch failed', err)
    );
    // Only BJ can see who's approved and who's asking.
    if (!isPrimaryAdmin(auth.currentUser && auth.currentUser.email)) return;
    unsubAllow = onSnapshot(
      collection(db, 'allowlist'),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ email: d.id, ...d.data() }));
        list.sort((a, b) => a.email.localeCompare(b.email));
        onAllowlist(list);
      },
      (err) => console.warn('allowlist watch failed', err)
    );
    unsubRequests = onSnapshot(
      collection(db, 'accessRequests'),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.requestedAt?.seconds || 0) - (a.requestedAt?.seconds || 0));
        if (onRequests) onRequests(list);
      },
      (err) => console.warn('requests watch failed', err)
    );
  };

  // Someone who isn't approved yet: file their request (once) and wait. When
  // BJ approves, their allowlist entry appears and the app opens by itself.
  const waitForApproval = async (user, email) => {
    const reqRef = doc(db, 'accessRequests', email);
    try {
      const existing = await getDoc(reqRef);
      if (!existing.exists()) {
        await setDoc(reqRef, {
          email,
          name: String(user.displayName || '').slice(0, 100),
          photo: String(user.photoURL || '').slice(0, 2000),
          status: 'pending',
          requestedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.error('could not file access request', err);
    }
    const unA = onSnapshot(doc(db, 'allowlist', email), (snap) => {
      if (snap.exists()) {
        stopWatches();
        onAccess('ok');
        startWatches();
      }
    }, (err) => console.warn('waiting for approval', err));
    const unR = onSnapshot(reqRef, (snap) => {
      if (onRequestStatus) onRequestStatus(snap.exists() ? snap.data().status : null);
    }, (err) => console.warn('request status', err));
    unsubMine = () => { unA(); unR(); };
  };

  // First run: the primary admin adds themselves, so the allowlist never has
  // to be seeded by hand in the Firebase console. The rules allow this for
  // exactly one address — for anyone else the write is refused and they land
  // on the "waiting for BJ" screen.
  const bootstrapAdmin = async (email, user) => {
    try {
      await setDoc(doc(db, 'allowlist', email), {
        name: (user && user.displayName) || 'BJ',
        person: 'BJ',
        role: 'admin',
        addedBy: 'bootstrap',
        addedAt: serverTimestamp(),
      });
      return true;
    } catch (err) {
      console.error('admin bootstrap failed', err);
      return false;
    }
  };

  const checkAccess = async (user) => {
    onAccess('loading');
    try {
      const email = (user.email || '').toLowerCase();
      if (!email) { onAccess('pending'); return; }
      const snap = await getDoc(doc(db, 'allowlist', email));
      if (snap.exists()) {
        if (onMe) onMe(snap.data());   // who BJ says this is (drives the Ours tab)
        onAccess('ok');
        startWatches();
        return;
      }
      if (isPrimaryAdmin(email) && await bootstrapAdmin(email, user)) {
        if (onMe) onMe({ person: 'BJ' });
        onAccess('ok');
        startWatches();
        return;
      }
      onAccess('pending');
      await waitForApproval(user, email);
    } catch (err) {
      console.error('access check failed', err);
      onAccess(err.code === 'permission-denied' ? 'pending' : 'error');
    }
  };

  // Complete a redirect-based sign-in if one is in flight (iOS popup fallback).
  getRedirectResult(auth).catch((err) => console.warn('redirect sign-in', err));

  onAuthStateChanged(auth, (user) => {
    stopWatches();
    if (!user) {
      onAuth(null);
      onAccess('signedout');
      return;
    }
    onAuth({ name: user.displayName, email: user.email, photo: user.photoURL });
    checkAccess(user);
  });

  return {
    mode: 'firebase',
    warning: null,
    projectId: config.projectId,
    async signIn() {
      try {
        await signInWithPopup(auth, provider);
      } catch (err) {
        // Mobile Safari and in-app browsers often block popups — fall back to
        // a full-page redirect. A user-closed popup is not an error.
        const fallback = [
          'auth/popup-blocked',
          'auth/cancelled-popup-request',
          'auth/operation-not-supported-in-this-environment',
        ];
        if (fallback.includes(err.code)) {
          await signInWithRedirect(auth, provider);
        } else if (err.code !== 'auth/popup-closed-by-user') {
          throw new Error(explainAuthError(err), { cause: err });
        }
      }
    },
    async signOutUser() {
      stopWatches();
      await signOut(auth);
    },
    async recheckAccess() {
      if (auth.currentUser) await checkAccess(auth.currentUser);
    },
    async saveSubscription(id, data) {
      await setDoc(doc(db, 'subscriptions', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: (auth.currentUser && auth.currentUser.email) || null,
      });
    },
    async deleteSubscription(id) {
      await deleteDoc(doc(db, 'subscriptions', id));
    },
    // Approve someone ahead of time (they sign in and go straight in).
    async addFamilyEmail(email, name, person = '') {
      const id = normalizeEmail(email);
      if (!id || !id.includes('@')) throw new Error('That does not look like an email address.');
      if (!isPrimaryAdmin(auth.currentUser && auth.currentUser.email)) {
        throw new Error('Only BJ can approve people.');
      }
      await setDoc(doc(db, 'allowlist', id), {
        name: name || '',
        person: person || '',
        addedBy: auth.currentUser.email,
        addedAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, 'accessRequests', id)).catch(() => {});
    },
    async approveRequest(email, name, person) {
      await this.addFamilyEmail(email, name, person);
    },
    // Who lives in which home — BJ edits it in the Admin tab.
    async saveHomes(homes) {
      if (!isPrimaryAdmin(auth.currentUser && auth.currentUser.email)) {
        throw new Error('Only BJ can change the homes.');
      }
      await setDoc(doc(db, 'settings', 'homes'), {
        homes: homes.map((h) => ({ id: h.id, members: h.members })),
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser.email,
      });
    },
    // Which family member an approved login belongs to — BJ sets it.
    async setPerson(email, person) {
      if (!isPrimaryAdmin(auth.currentUser && auth.currentUser.email)) {
        throw new Error('Only BJ can change this.');
      }
      await setDoc(doc(db, 'allowlist', normalizeEmail(email)), { person: person || '' }, { merge: true });
    },
    async denyRequest(email) {
      if (!isPrimaryAdmin(auth.currentUser && auth.currentUser.email)) {
        throw new Error('Only BJ can turn down requests.');
      }
      await setDoc(doc(db, 'accessRequests', normalizeEmail(email)), { status: 'denied' }, { merge: true });
    },
    async clearRequest(email) {
      await deleteDoc(doc(db, 'accessRequests', normalizeEmail(email)));
    },
    async removeFamilyEmail(email) {
      const id = normalizeEmail(email);
      if (isPrimaryAdmin(id)) throw new Error('The primary admin can\u2019t be removed.');
      if (!isPrimaryAdmin(auth.currentUser && auth.currentUser.email)) {
        throw new Error('Only the primary admin can remove family members.');
      }
      await deleteDoc(doc(db, 'allowlist', id));
    },
  };
}
