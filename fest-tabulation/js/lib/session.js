// Who is signed in, and what are they allowed to do.
//
// Firebase Auth proves identity. The ROLE lives in /users/{uid}, which only
// an Admin can write — so a user cannot promote themselves. Security Rules
// read the same document, meaning the browser and the database agree on
// permissions without a server in between.
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
  createUserWithEmailAndPassword, updatePassword, deleteUser,
  EmailAuthProvider, reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import { auth, withSecondaryAuth, LOGIN_DOMAIN } from "./firebase.js";
import { getOne, put, remove, getAll } from "./db.js";

export const session = { user: null, role: null, refId: null, name: null, ready: false };

const listeners = new Set();
export function onSession(fn) { listeners.add(fn); if (session.ready) fn(session); return () => listeners.delete(fn); }
function emit() { listeners.forEach(fn => fn(session)); }

export function startSessionWatch() {
  return new Promise(resolve => {
    let settled = false;
    onAuthStateChanged(auth, async user => {
      if (user) {
        const profile = await getOne("users", user.uid);
        session.user  = user;
        session.role  = profile?.role  ?? null;
        session.refId = profile?.refId ?? null;
        session.name  = profile?.name  ?? "Account";
      } else {
        Object.assign(session, { user: null, role: null, refId: null, name: null });
      }
      session.ready = true;
      emit();
      if (!settled) { settled = true; resolve(session); }
    });
  });
}

export const is = {
  admin:   () => session.role === "admin",
  coAdmin: () => session.role === "coAdmin",
  staff:   () => session.role === "admin" || session.role === "coAdmin",
  judge:   () => session.role === "judge",
  house:   () => session.role === "house",
  signedIn:() => !!session.user
};

/** Synthetic address for an account. No mail is ever sent to it. */
export function loginEmail(slug) { return `${slug}@${LOGIN_DOMAIN}`; }

export async function login(slug, password) {
  await signInWithEmailAndPassword(auth, loginEmail(slug), password);
}

export async function logout() { await signOut(auth); }

/** Names shown in the login dropdown. Public — contains no secrets. */
export async function loginNames(role) {
  const rows = await getAll("loginDirectory");
  return rows.filter(r => r.role === role).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * First-run only: creates the Admin account on the MAIN Auth connection,
 * not the secondary one.
 *
 * This is deliberately different from createAccount(). Security Rules only
 * allow the Admin's own role document to be written by someone signed in
 * AS that exact uid while no fest exists yet — so signing in must happen
 * before the role document write, not after. Since nobody is signed in to
 * begin with, there is no existing session to protect here, so using the
 * main connection directly (which signs the browser in as a side effect)
 * is both safe and necessary.
 */
export async function bootstrapAdmin({ password, name = "Admin" }) {
  const slug = "admin";
  const cred = await createUserWithEmailAndPassword(auth, loginEmail(slug), password);
  const uid = cred.user.uid;
  await put("users", uid, { role: "admin", refId: uid, name });
  await put("loginDirectory", slug, { name, role: "admin", slug, uid, refId: uid });
  return uid;
}

/**
 * Create an account without disturbing the current session (see
 * withSecondaryAuth). Writes three things: the Auth user, the role
 * document, and the public dropdown entry.
 *
 * Only for use by an already-signed-in Admin creating OTHER accounts
 * (judges, houses, co-admins) — not for the first-run Admin itself, which
 * needs bootstrapAdmin() above instead.
 */
export async function createAccount({ slug, password, role, name, refId }) {
  const uid = await withSecondaryAuth(async secAuth => {
    const cred = await createUserWithEmailAndPassword(secAuth, loginEmail(slug), password);
    return cred.user.uid;
  });
  await put("users", uid, { role, refId: refId ?? uid, name });
  await put("loginDirectory", slug, { name, role, slug, uid, refId: refId ?? uid });
  return uid;
}

/**
 * Remove an account's access. The Firebase Auth user itself can only be
 * deleted by an admin SDK or by the user themselves, so we revoke the role
 * document instead — without it, every Security Rule denies the request and
 * the account is inert.
 */
export async function revokeAccount({ slug, uid }) {
  await remove("users", uid);
  await remove("loginDirectory", slug);
}

/**
 * Give an existing person a new password.
 *
 * The browser SDK cannot change another user's password, and cannot delete
 * their Auth account either — both are Admin-SDK-only operations that need
 * a server. So instead of editing the old login, this issues a NEW one and
 * revokes the old.
 *
 * The person keeps their name, their record and all their data (same
 * refId); only the hidden slug behind the login changes, from e.g.
 * "ann-mary" to "ann-mary-r2". Since they sign in by picking their name
 * from a dropdown, they never see the difference.
 *
 * The old Auth entry is left orphaned in Firebase console → Authentication.
 * It is inert: its role document is gone, so every Security Rule denies it.
 */
export async function reissueLogin({ oldSlug, oldUid, role, name, refId, password }) {
  const base = slugify(name);
  const existing = await getAll("loginDirectory");
  const taken = new Set(existing.map(r => r.id));
  let slug = base, n = 2;
  while (taken.has(slug)) slug = `${base}-r${n++}`;

  const uid = await withSecondaryAuth(async secAuth => {
    const cred = await createUserWithEmailAndPassword(secAuth, loginEmail(slug), password);
    return cred.user.uid;
  });

  await put("users", uid, { role, refId, name });
  await put("loginDirectory", slug, { name, role, slug, uid, refId });

  // Revoke the old one only after the new one exists, so a failure midway
  // leaves the person with a working login rather than none.
  if (oldUid) await remove("users", oldUid);
  if (oldSlug && oldSlug !== slug) await remove("loginDirectory", oldSlug);

  return { slug, uid };
}

export async function changeOwnPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in.");
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

/**
 * Delete the currently signed-in Auth user permanently.
 *
 * The client SDK can only ever delete the account making the request — it
 * cannot delete anyone else's login. This is why a full in-app reset can
 * revoke every other account's access (by removing its role document) but
 * can only fully erase the ONE account doing the resetting.
 */
export async function deleteOwnAccount(currentPassword) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in.");
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);   // required before a sensitive delete
  await deleteUser(user);
}

/** Firebase Auth's own floor is 6 characters. It cannot be lowered. */
export const MIN_PASSWORD = 6;
export function validatePassword(pw, confirm) {
  if (!pw || pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
  if (pw !== confirm) return "Passwords do not match.";
  return null;
}

/** URL-safe id derived from a display name, e.g. "Ann Mary" → "ann-mary". */
export function slugify(s) {
  return String(s).toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "acct";
}
