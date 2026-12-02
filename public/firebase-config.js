// ─────────────────────────────────────────────────────────────────────────────
// Firebase configuration for Layher Streaming.
//
// These values identify the project — they are not secrets, and Google expects
// them to ship in client-side code. What actually keeps the family's logins
// private is the combination of Google sign-in, the `allowlist` collection, and
// the rules in firestore.rules, which refuse to serve anyone else.
//
// Project console: https://console.firebase.google.com/project/layher-streaming
// ─────────────────────────────────────────────────────────────────────────────

export const firebaseConfig = {
  apiKey: "AIzaSyC4HuRPp-nbN_Jfyo_X7FFoo_HuCrqwoBE",
  // Sign-in finishes on the app's own address. On iPhones (Safari, home-screen
  // icons) a sign-in that hops to firebaseapp.com loses its state and fails
  // with "Unable to process request due to missing initial state". Firebase
  // Hosting serves /__/auth/handler on this site, and
  // https://layher-tv.web.app/__/auth/handler is an authorized redirect URI
  // on the Google OAuth client (Google Cloud → APIs & Services → Credentials).
  authDomain: "layher-tv.web.app",
  projectId: "layher-streaming",
  storageBucket: "layher-streaming.firebasestorage.app",
  messagingSenderId: "166637190160",
  appId: "1:166637190160:web:0cd039c870f8ba33889e95",
  measurementId: "G-3DSL6H3PJV",
};
