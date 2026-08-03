// ─────────────────────────────────────────────────────────────
//  Firebase configuration for this deployment.
//
//  These values are PUBLIC by design. Anyone can read them in
//  view-source. That is not a leak — they identify the project,
//  they do not grant access to it. All security lives in
//  firestore.rules.
// ─────────────────────────────────────────────────────────────

export const firebaseConfig = {
  apiKey: "AIzaSyCOtSsuvCS_Y2HxEIqTjZJMZgoCQlyAx8M",
  authDomain: "meelad-fest-v2.firebaseapp.com",
  projectId: "meelad-fest-v2",
  storageBucket: "meelad-fest-v2.firebasestorage.app",
  messagingSenderId: "365937086451",
  appId: "1:365937086451:web:c02e351b9002e3daf8cc86"
};

// Internal login domain. Accounts are created as
// <slug>@festlogin.local — these are never real mailboxes and no
// email is ever sent. Change it only if you want to, it makes no
// functional difference.
export const LOGIN_DOMAIN = "festlogin.local";
