// Security-rule tests: run firestore.rules in the local Firestore emulator and
// try every way in — the right people get through, nobody else does.
//
//   npm install --no-save @firebase/rules-unit-testing firebase
//   java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-*.jar --port=8085 &
//   node --test test/rules.test.mjs
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const BJ = 'ben.layher@gmail.com';
const TABITHA = 'tabitha@gmail.com';        // approved family
const EDDIE = 'eddie@gmail.com';            // signed in, not approved
const ts = () => firebase.firestore.FieldValue.serverTimestamp();

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'layher-rules-test',
    firestore: {
      rules: readFileSync(process.env.RULES_FILE || new URL('../firestore.rules', import.meta.url), 'utf8'),
      host: '127.0.0.1',
      port: Number(process.env.FIRESTORE_PORT || 8085),
    },
  });
});
after(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`allowlist/${BJ}`).set({ name: 'BJ' });
    await db.doc(`allowlist/${TABITHA}`).set({ name: 'Tabitha' });
    await db.doc('subscriptions/netflix').set({ owned: true, owner: 'BJ', login: { pass: 'secret' } });
    await db.doc('accessRequests/cousin@gmail.com').set({ email: 'cousin@gmail.com', name: 'Cousin', photo: '', status: 'pending' });
  });
});

// A Google sign-in with a verified email — the only kind the rules accept.
const google = (email, extra = {}) => env.authenticatedContext(email.split('@')[0], {
  email, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...extra,
}).firestore();
const password = (email) => env.authenticatedContext(`pw-${email}`, {
  email, email_verified: true, firebase: { sign_in_provider: 'password' },
}).firestore();
const anonymous = () => env.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();

const goodRequest = (email) => ({ email, name: 'Eddie', photo: '', status: 'pending', requestedAt: ts() });

/* ── Nobody signed in ── */

test('signed out: nothing is readable or writable', async () => {
  const db = signedOut();
  await assertFails(db.doc('subscriptions/netflix').get());
  await assertFails(db.collection('allowlist').get());
  await assertFails(db.doc(`allowlist/${TABITHA}`).get());
  await assertFails(db.collection('accessRequests').get());
  await assertFails(db.doc('accessRequests/x@gmail.com').set(goodRequest('x@gmail.com')));
});

/* ── Google only ── */

test('a password sign-in with an approved email gets nothing', async () => {
  const db = password(TABITHA);
  await assertFails(db.doc('subscriptions/netflix').get());
  await assertFails(db.doc(`allowlist/${TABITHA}`).get());
});

test('a password sign-in using BJ’s email cannot act as admin', async () => {
  const db = password(BJ);
  await assertFails(db.collection('allowlist').get());
  await assertFails(db.doc('allowlist/intruder@gmail.com').set({ name: 'x' }));
  await assertFails(db.collection('accessRequests').get());
  await assertFails(db.doc('subscriptions/netflix').get());
});

test('anonymous sign-in gets nothing', async () => {
  const db = anonymous();
  await assertFails(db.doc('subscriptions/netflix').get());
  await assertFails(db.collection('allowlist').get());
});

test('a Google account with an unverified email gets nothing', async () => {
  const db = google(TABITHA, { email_verified: false });
  await assertFails(db.doc('subscriptions/netflix').get());
});

/* ── Someone who signed in but isn't approved ── */

test('not approved: cannot see or touch the family’s data', async () => {
  const db = google(EDDIE);
  await assertFails(db.doc('subscriptions/netflix').get());
  await assertFails(db.collection('subscriptions').get());
  await assertFails(db.doc('subscriptions/netflix').set({ owned: true }));
  await assertFails(db.collection('allowlist').get());
  await assertFails(db.doc(`allowlist/${TABITHA}`).get());
});

test('not approved: can check their own status', async () => {
  const db = google(EDDIE);
  await assertSucceeds(db.doc(`allowlist/${EDDIE}`).get());
  await assertSucceeds(db.doc(`accessRequests/${EDDIE}`).get());
});

test('not approved: can file one pending request for themselves', async () => {
  const db = google(EDDIE);
  await assertSucceeds(db.doc(`accessRequests/${EDDIE}`).set(goodRequest(EDDIE)));
});

test('not approved: cannot approve themselves or rig the request', async () => {
  const db = google(EDDIE);
  await assertFails(db.doc(`allowlist/${EDDIE}`).set({ name: 'Eddie' }));
  await assertFails(db.doc(`accessRequests/${EDDIE}`).set({ ...goodRequest(EDDIE), status: 'approved' }));
  await assertFails(db.doc(`accessRequests/${EDDIE}`).set({ ...goodRequest(EDDIE), role: 'admin' }));
  await assertFails(db.doc(`accessRequests/${EDDIE}`).set({ ...goodRequest(EDDIE), requestedAt: new Date(2020, 0, 1) }));
  await assertFails(db.doc(`accessRequests/${EDDIE}`).set({ ...goodRequest(EDDIE), email: 'someone@gmail.com' }));
});

test('not approved: cannot file a request for someone else, or read others’', async () => {
  const db = google(EDDIE);
  await assertFails(db.doc('accessRequests/someone@gmail.com').set(goodRequest('someone@gmail.com')));
  await assertFails(db.doc('accessRequests/cousin@gmail.com').get());
  await assertFails(db.collection('accessRequests').get());
});

test('not approved: once filed, cannot change or delete their request', async () => {
  const db = google(EDDIE);
  await assertSucceeds(db.doc(`accessRequests/${EDDIE}`).set(goodRequest(EDDIE)));
  await assertFails(db.doc(`accessRequests/${EDDIE}`).update({ status: 'approved' }));
  await assertFails(db.doc(`accessRequests/${EDDIE}`).delete());
});

/* ── Approved family (not BJ) ── */

test('family: can read and edit subscriptions', async () => {
  const db = google(TABITHA);
  await assertSucceeds(db.doc('subscriptions/netflix').get());
  await assertSucceeds(db.collection('subscriptions').get());
  await assertSucceeds(db.doc('subscriptions/hulu~danny-nicki').set({ owned: true }));
  await assertSucceeds(db.doc('subscriptions/hulu~danny-nicki').delete());
});

test('family: cannot see, add, change or remove who gets in', async () => {
  const db = google(TABITHA);
  await assertSucceeds(db.doc(`allowlist/${TABITHA}`).get());
  await assertFails(db.collection('allowlist').get());
  await assertFails(db.doc(`allowlist/${BJ}`).get());
  await assertFails(db.doc('allowlist/friend@gmail.com').set({ name: 'Friend' }));
  await assertFails(db.doc(`allowlist/${TABITHA}`).update({ name: 'T' }));
  await assertFails(db.doc(`allowlist/${BJ}`).delete());
  await assertFails(db.doc(`allowlist/${TABITHA}`).delete());
});

test('family: cannot see or answer access requests', async () => {
  const db = google(TABITHA);
  await assertFails(db.collection('accessRequests').get());
  await assertFails(db.doc('accessRequests/cousin@gmail.com').get());
  await assertFails(db.doc('accessRequests/cousin@gmail.com').update({ status: 'denied' }));
  await assertFails(db.doc('accessRequests/cousin@gmail.com').delete());
});

test('family: no other collections exist for anyone', async () => {
  const db = google(TABITHA);
  await assertFails(db.doc('anything/else').get());
  await assertFails(db.doc('anything/else').set({ a: 1 }));
});

/* ── BJ ── */

test('BJ: sees and answers requests', async () => {
  const db = google(BJ);
  await assertSucceeds(db.collection('accessRequests').get());
  await assertSucceeds(db.doc('accessRequests/cousin@gmail.com').set({ status: 'denied' }, { merge: true }));
  await assertSucceeds(db.doc('accessRequests/cousin@gmail.com').delete());
});

test('BJ: approves, renames and removes people', async () => {
  const db = google(BJ);
  await assertSucceeds(db.collection('allowlist').get());
  await assertSucceeds(db.doc('allowlist/cousin@gmail.com').set({ name: 'Cousin', addedBy: BJ }));
  await assertSucceeds(db.doc(`allowlist/${TABITHA}`).update({ name: 'Tabitha L.' }));
  await assertSucceeds(db.doc(`allowlist/${TABITHA}`).delete());
});

test('BJ: cannot remove himself', async () => {
  await assertFails(google(BJ).doc(`allowlist/${BJ}`).delete());
});

test('BJ: a fresh database lets him add himself (first sign-in)', async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`allowlist/${BJ}`).delete());
  const db = google(BJ);
  await assertSucceeds(db.doc('subscriptions/netflix').get());
  await assertSucceeds(db.doc(`allowlist/${BJ}`).set({ name: 'BJ', role: 'admin' }));
});

test('BJ’s email in different capitals is still BJ', async () => {
  const db = google('Ben.Layher@Gmail.com');
  await assertSucceeds(db.collection('accessRequests').get());
});

/* ── Approval actually lets someone in, removal shuts them out ── */

test('approve → in; remove → out', async () => {
  const eddie = google(EDDIE);
  await assertFails(eddie.doc('subscriptions/netflix').get());
  await google(BJ).doc(`allowlist/${EDDIE}`).set({ name: 'Eddie' });
  await assertSucceeds(eddie.doc('subscriptions/netflix').get());
  await google(BJ).doc(`allowlist/${EDDIE}`).delete();
  await assertFails(eddie.doc('subscriptions/netflix').get());
});

/* ── Who lives where (settings/homes) ── */

test('homes: family can read them, only BJ can change them', async () => {
  const homes = { homes: [{ id: 'bj-tabitha', members: ['BJ', 'Tabitha', 'Amanda'] }] };
  await assertSucceeds(google(BJ).doc('settings/homes').set(homes));
  await assertSucceeds(google(TABITHA).doc('settings/homes').get());
  await assertFails(google(TABITHA).doc('settings/homes').set(homes));
  await assertFails(google(EDDIE).doc('settings/homes').get());
  await assertFails(signedOut().doc('settings/homes').get());
  await assertFails(password(BJ).doc('settings/homes').set(homes));
});

test('family cannot change who a login belongs to', async () => {
  await assertFails(google(TABITHA).doc(`allowlist/${TABITHA}`).set({ name: 'Tabitha', person: 'BJ' }, { merge: true }));
  await assertSucceeds(google(BJ).doc(`allowlist/${TABITHA}`).set({ person: 'Tabitha' }, { merge: true }));
});
