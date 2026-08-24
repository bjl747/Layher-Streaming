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
  authDomain: "layher-streaming.firebaseapp.com",
  projectId: "layher-streaming",
  storageBucket: "layher-streaming.firebasestorage.app",
  messagingSenderId: "166637190160",
  appId: "1:166637190160:web:0cd039c870f8ba33889e95",
  measurementId: "G-3DSL6H3PJV",
};
