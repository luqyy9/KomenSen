// Firestore-backed data layer. Every function here is async. The UI awaits
// these and then calls refresh() to re-render. Auth is Firebase Auth; user
// profile data (name, income, personalSpends) lives in Firestore.
'use client';

import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  runTransaction,
  arrayUnion,
  writeBatch,
  deleteField,
} from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { activeIds, adminIds, applyJoin, applyLeave } from './membership.js';
import { splitUserPatch, mergeUser, rootToPrivate } from './users.js';
import { mergeConcurrentGroup } from './group-concurrency.js';

const USERS = 'users';
const GROUPS = 'groups';
const COUNTERS = 'counters';
const PRIVATE_DOC = 'profile';
const USER_LOOKUPS = 'userLookups';
const groupSnapshots = new WeakMap();

export function uid(prefix = '') {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// ---------- session ----------

function userPrivateRef(userId) {
  return doc(db, USERS, userId, 'private', PRIVATE_DOC);
}

// Subscribes to Firebase auth state; cb receives the Firestore user profile
// (or null). Returns an unsubscribe function. On failure cb(null, err).
export function watchUser(cb) {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) { cb(null); return; }
    try {
      cb(await profileByAuthUid(fbUser));
    } catch (err) {
      cb(null, err);
    }
  });
}

export function currentUser() {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;
  // Public fields only: income and personalSpends live in the private doc.
  return { id: fbUser.uid, name: fbUser.displayName || 'User', email: fbUser.email || '', photo: '' };
}

export async function logout() {
  await signOut(auth);
}

// Public IDs follow U00001 / G00001: an atomically incremented counter doc
// reserves the next number, so concurrent creations can never collide.
async function nextEntityNo(counterId) {
  const ref = doc(db, COUNTERS, counterId);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const n = (snap.exists() ? snap.data().value : 0) + 1;
    tx.set(ref, { value: n });
    return n;
  });
}

function entityId(counterId, prefix, n) {
  return prefix + String(n).padStart(5, '0');
}

async function nextGroupId() {
  const n = await nextEntityNo('groupNo');
  return entityId('groupNo', 'G', n);
}

export function userNoLabel(n) {
  return 'U' + String(n).padStart(5, '0');
}

export function groupNoLabel(n) {
  return 'G' + String(n).padStart(5, '0');
}

// ---------- accounts ----------

export async function signUp(name, email, password, photo) {
  if (!name.trim()) return { error: 'Name is required.' };
  const norm = email.trim().toLowerCase();
  if (!norm || !norm.includes('@')) return { error: 'A valid email is required.' };
  if ((password || '').length < 4) return { error: 'Password must be at least 4 characters.' };
  try {
    const cred = await createUserWithEmailAndPassword(auth, norm, password);
    await updateProfile(cred.user, { displayName: name.trim() });
    const user = await profileByAuthUid(cred.user, { name: name.trim(), email: norm, photo: photo || '' });
    return { user };
  } catch (e) {
    if (e.code === 'auth/email-already-in-use') return { error: 'That email is already signed up.' };
    if (e.code === 'auth/weak-password') return { error: 'Password must be at least 6 characters.' };
    if (e.code === 'permission-denied') {
      return {
        error:
          'Your account was created, but your profile could not be saved (database permissions). Log in again once the app owner has deployed the Firestore rules.',
      };
    }
    return { error: e.message };
  }
}

export async function login(email, password) {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    const profile = await profileByAuthUid(cred.user);
    return { user: profile };
  } catch (e) {
    if (e.code === 'permission-denied') {
      return {
        error:
          'Signed in, but your profile could not be loaded (database permissions). If this is your app, deploy the Firestore rules.',
      };
    }
    return { error: 'Wrong email or password.' };
  }
}

// Sends Firebase's standard password-reset email to the given address.
export async function resetPassword(email) {
  const norm = (email || '').trim().toLowerCase();
  if (!norm || !norm.includes('@')) return { error: 'Enter your email above first.' };
  try {
    await sendPasswordResetEmail(auth, norm);
    return {};
  } catch (e) {
    if (e.code === 'auth/invalid-email') return { error: 'That email address is not valid.' };
    // auth/user-not-found and similar are reported generically so the form
    // doesn't leak which emails have accounts.
    return { error: 'Could not send a reset email. Try again in a moment.' };
  }
}

// Find the profile doc by its authUid mapping. Creates the profile if it is
// missing. The in-flight map prevents the auth listener and login from
// double-creating a profile for the same account in the same session.
const profileInFlight = new Map();

async function profileByAuthUid(fbUser, profile = {}) {
  if (profileInFlight.has(fbUser.uid)) {
    const inFlight = profileInFlight.get(fbUser.uid);
    return Object.keys(profile).length
      ? inFlight.then((user) => updateUser(user.id, profile))
      : inFlight;
  }
  const p = (async () => {
    const lookupRef = doc(db, USER_LOOKUPS, fbUser.uid);
    const lookupBeforeTransaction = await getDoc(lookupRef);
    let existingUserId = null;
    if (!lookupBeforeTransaction.exists()) {
      const matchingProfiles = await getDocs(
        query(collection(db, USERS), where('authUid', '==', fbUser.uid))
      );
      if (!matchingProfiles.empty) {
        existingUserId = matchingProfiles.docs[0].id;
      } else {
        const legacyProfile = await getDoc(doc(db, USERS, fbUser.uid));
        if (legacyProfile.exists()) existingUserId = legacyProfile.id;
      }
    }

    const userId = await runTransaction(db, async (tx) => {
      const lookupSnap = await tx.get(lookupRef);
      const mappedUserId = lookupSnap.exists() ? lookupSnap.data().userId : null;
      if (mappedUserId) {
        const mappedRef = doc(db, USERS, mappedUserId);
        const mappedProfile = await tx.get(mappedRef);
        if (mappedProfile.exists()) {
          if (Object.keys(profile).length) tx.update(mappedRef, profile);
          return mappedUserId;
        }
      }

      const candidateRef = existingUserId ? doc(db, USERS, existingUserId) : null;
      const candidateProfile = candidateRef ? await tx.get(candidateRef) : null;
      let existingProfile = candidateProfile?.exists() ? candidateProfile.data() : null;

      // mappedUserId may point at a deleted legacy doc (raw authUid key with no
      // authUid field). Trusting it would re-create an orphan profile, so only
      // reuse it when it looks like a proper entity id.
      const safeMapped = /^U\d{5}$/.test(mappedUserId || '') ? mappedUserId : null;
      let reservedUserId = existingProfile ? existingUserId : safeMapped;
      if (!reservedUserId) {
        // Reserve the next user number inside this transaction. A nested
        // runTransaction here is not supported by the Firestore SDK, so the
        // counter doc is read and written directly on this transaction.
        const counterRef = doc(db, COUNTERS, 'userNo');
        const counterSnap = await tx.get(counterRef);
        const n = (counterSnap.exists() ? counterSnap.data().value : 0) + 1;
        tx.set(counterRef, { value: n });
        reservedUserId = entityId('userNo', 'U', n);
      }
      if (!existingProfile) {
        existingProfile = {
          id: reservedUserId,
          authUid: fbUser.uid,
          userNoLabel: reservedUserId,
          name: profile.name || fbUser.displayName || 'User',
          email: profile.email || fbUser.email || '',
          photo: profile.photo || '',
          lastGroupId: null,
        };
        tx.set(doc(db, USERS, reservedUserId), existingProfile);
        tx.set(userPrivateRef(reservedUserId), { income: 80000, personalSpends: [] });
      } else if (Object.keys(profile).length) {
        tx.update(candidateRef, profile);
      }
      if (!lookupSnap.exists()) tx.set(lookupRef, { userId: reservedUserId });
      return reservedUserId;
    });

    const publicRef = doc(db, USERS, userId);
    const privateRef = userPrivateRef(userId);
    const [pub, priv] = await Promise.all([getDoc(publicRef), getDoc(privateRef)]);
    let currentPublicDoc = pub.exists() ? pub.data() : {};
    let privateDoc = priv.exists() ? priv.data() : undefined;

    if (Object.prototype.hasOwnProperty.call(currentPublicDoc, 'income')
      || Object.prototype.hasOwnProperty.call(currentPublicDoc, 'personalSpends')) {
      const split = rootToPrivate(currentPublicDoc);
      await setDoc(privateRef, split.privateDoc, { merge: true });
      await updateDoc(publicRef, { income: deleteField(), personalSpends: deleteField() });
      currentPublicDoc = split.publicDoc;
      privateDoc = split.privateDoc;
    }

    return mergeUser(currentPublicDoc, privateDoc);
  })();
  profileInFlight.set(fbUser.uid, p);
  try {
    return await p;
  } finally {
    profileInFlight.delete(fbUser.uid);
  }
}

export async function updateUser(userId, patch) {
  const { publicPatch, privatePatch } = splitUserPatch(patch);
  // Never call updateDoc with an empty object — Firestore throws.
  if (Object.keys(privatePatch).length) {
    await setDoc(userPrivateRef(userId), privatePatch, { merge: true });
  }
  if (Object.keys(publicPatch).length) {
    await updateDoc(doc(db, USERS, userId), publicPatch);
  }
  const [pub, priv] = await Promise.all([
    getDoc(doc(db, USERS, userId)),
    getDoc(userPrivateRef(userId)),
  ]);
  const merged = mergeUser(pub.exists() ? pub.data() : {}, priv.exists() ? priv.data() : undefined);
  // loadUsersByIds skips ids already in the cache, so every write must refresh
  // the cached public profile or name changes stay stale until reload.
  userCache.set(userId, {
    id: merged.id || userId,
    name: merged.name,
    email: merged.email,
    photo: merged.photo,
    userNoLabel: merged.userNoLabel,
    lastGroupId: merged.lastGroupId ?? null,
  });
  return merged;
}

// Reads the current profile straight from Firestore so the UI can refresh
// after its own writes: the watchUser subscription only fires on auth
// changes, so private-profile edits (income, personal spends) would stay
// stale on screen without this re-fetch.
export async function getProfile(userId) {
  const [pub, priv] = await Promise.all([
    getDoc(doc(db, USERS, userId)),
    getDoc(userPrivateRef(userId)),
  ]);
  return mergeUser(pub.exists() ? pub.data() : {}, priv.exists() ? priv.data() : undefined);
}

// ---------- groups ----------

function makeCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += alphabet[Math.floor(Math.random() * alphabet.length)];
  return c;
}

function todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export async function createGroup(user, { name, type, maxMembers }) {
  if (!name.trim()) return { error: 'Group name is required.' };
  const max = Math.min(12, Math.max(2, parseInt(maxMembers) || 6));
  const groupId = await nextGroupId();
  const group = {
    id: groupId, groupNoLabel: groupId,
    name: name.trim(), type: type || 'Other', maxMembers: max,
    inviteCode: makeCode(), createdBy: user.id,
    members: [{ userId: user.id, role: 'admin', moveIn: todayISO(), moveOut: null }],
    activeMemberIds: [user.id],
    formerMemberIds: [],
    adminIds: [user.id],
    receipts: [], bills: [], settlements: [], daysHome: {},
  };
  await setDoc(doc(db, GROUPS, groupId), group);
  try {
    // The invite document is how non-members discover a house. A group nobody
    // can discover is worse than no group, so roll back if this write fails.
    await setDoc(doc(db, 'invites', group.inviteCode), {
      groupId, name: group.name, type: group.type, maxMembers: group.maxMembers,
    });
  } catch {
    await deleteDoc(doc(db, GROUPS, groupId)).catch(() => {});
    return { error: 'Could not create the invite code. Try again.' };
  }
  await updateUser(user.id, { lastGroupId: groupId });
  return { group };
}

export async function saveGroup(group, originalGroup) {
  const original = originalGroup || groupSnapshots.get(group) || {};
  const ref = doc(db, GROUPS, group.id);
  let savedGroup;
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    savedGroup = mergeConcurrentGroup(snap.exists() ? snap.data() : {}, original, group);
    tx.set(ref, savedGroup);
  });
  groupSnapshots.set(group, JSON.parse(JSON.stringify(savedGroup)));
}

export async function getGroup(groupId) {
  if (!groupId) return null;
  const snap = await getDoc(doc(db, GROUPS, groupId));
  if (!snap.exists()) return null;
  const group = snap.data();
  groupSnapshots.set(group, JSON.parse(JSON.stringify(group)));
  return group;
}

// Two-step settlement. The debtor marks the pair's current transfer as paid:
// the pair's open record (paidByDebtor, not confirmedByCreditor) is updated
// in place to the transfer's current amount, or appended if the pair has none
// yet. Confirmed records are never touched — balances() has already folded
// them in, and dropping one would revert the payment. Updating in place (same
// id) also survives saveGroup's concurrency merge, which is append-only and
// would silently resurrect a removed record against real Firestore.
export async function markTransferPaid(groupId, transfer) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  const open = (group.settlements || []).find(
    (s) => s.from === transfer.from && s.to === transfer.to && s.paidByDebtor && !s.confirmedByCreditor
  );
  if (open) {
    open.amountSen = transfer.amountSen;
    open.paidByDebtor = true;
    open.confirmedByCreditor = false;
  } else {
    group.settlements.push({
      id: uid('s_'),
      from: transfer.from,
      to: transfer.to,
      amountSen: transfer.amountSen,
      paidByDebtor: true,
      confirmedByCreditor: false,
    });
  }
  await saveGroup(group);
  return {};
}

// The creditor's half of the two-step settlement: confirm the open record the
// debtor created. Matching is on (from, to, amountSen) so a re-computed
// transfer can never confirm a stale record of a different amount.
export async function confirmTransfer(groupId, transfer) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  const record = (group.settlements || []).find(
    (s) => s.from === transfer.from
      && s.to === transfer.to
      && s.amountSen === transfer.amountSen
      && s.paidByDebtor
      && !s.confirmedByCreditor
  );
  if (!record) return { error: 'This transfer changed — nothing to confirm.' };
  record.confirmedByCreditor = true;
  await saveGroup(group);
  return {};
}

export async function groupsForUser(userId) {
  // array-contains on a single field needs no composite index.
  const snap = await getDocs(query(
    collection(db, GROUPS),
    where('activeMemberIds', 'array-contains', userId)
  ));
  return snap.docs.map((d) => d.data());
}

export async function findGroupByCode(code) {
  const norm = (code || '').trim().toUpperCase();
  if (!norm) return null;
  // Invites are readable by any signed-in user; the group itself is not.
  const snap = await getDoc(doc(db, 'invites', norm));
  return snap.exists() ? { ...snap.data(), code: norm } : null;
}

export async function joinByCode(user, code, moveIn) {
  // Do not read the group here — the joiner is not a member yet and the rules
  // deny the read. Everything the UI needs comes from the invite document.
  const invite = await findGroupByCode(code);
  if (!invite) return { error: 'Invalid invite code.' };
  const groupId = invite.groupId;
  try {
    // Write blindly and let the rules decide (joinsNew: not active, never a
    // former member, capacity, and only these two array fields changed).
    await updateDoc(doc(db, GROUPS, groupId), {
      activeMemberIds: arrayUnion(user.id),
      members: arrayUnion({
        userId: user.id,
        role: 'member',
        moveIn: moveIn || todayISO(),
        moveOut: null,
      }),
    });
  } catch (e) {
    if (e.code === 'permission-denied') {
      return {
        error:
          'Could not join. The house may be full, or you lived here before — ask an admin to move you back in.',
      };
    }
    throw e;
  }
  await updateUser(user.id, { lastGroupId: groupId });
  return {
    group: { id: groupId, name: invite.name, type: invite.type, maxMembers: invite.maxMembers },
  };
}

export async function addByEmail(actorId, groupId, email, moveIn) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can add members.' };
  const norm = email.trim().toLowerCase();
  const snap = await getDocs(query(collection(db, USERS), where('email', '==', norm)));
  if (snap.empty) return { error: 'No account with that email yet — share the invite code instead.' };
  const user = snap.docs[0].data();
  const res = applyJoin(group, user, moveIn || todayISO());
  if (res.error) return { error: res.error };
  await saveGroup(res.group, groupSnapshots.get(group));
  return { group: res.group };
}

export async function regenerateCode(actorId, groupId) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can regenerate the code.' };
  const oldCode = group.inviteCode;
  const nextCode = makeCode();
  // Create the new invite before the group points at it: if this fails, the
  // old code keeps working instead of producing a code nobody can use.
  try {
    await setDoc(doc(db, 'invites', nextCode), {
      groupId, name: group.name, type: group.type, maxMembers: group.maxMembers,
    });
  } catch {
    return { error: 'Could not generate a new invite code. Try again.' };
  }
  group.inviteCode = nextCode;
  await saveGroup(group);
  if (oldCode) await deleteDoc(doc(db, 'invites', oldCode)).catch(() => {});
  return { group };
}

export function isAdmin(group, userId) {
  return adminIds(group).includes(userId);
}

export async function setRole(actorId, groupId, userId, role) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can change roles.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  const admins = adminIds(group);
  if (role !== 'admin' && admins.length === 1 && admins.includes(userId)) {
    return { error: 'There must be at least one admin.' };
  }
  group.members = group.members.map((x) => (x.userId === userId ? { ...x, role } : x));
  group.adminIds = role === 'admin'
    ? [...admins.filter((id) => id !== userId), userId]
    : admins.filter((id) => id !== userId);
  await saveGroup(group);
  return { group };
}

// Removes a member from active life but keeps their record with a move-out
// date, so shares in old bills/receipts stay intact and stay computable.
export async function removeMember(actorId, groupId, userId) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can remove members.' };
  const res = applyLeave(group, userId, todayISO());
  if (res.error) return { error: res.error };
  await saveGroup(res.group, groupSnapshots.get(group));
  return { group: res.group };
}

export async function setMoveDates(groupId, userId, { moveIn, moveOut }) {
  const group = await getGroup(groupId);
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  if (moveIn !== undefined) m.moveIn = moveIn;
  if (moveOut !== undefined) m.moveOut = moveOut || null;
  await saveGroup(group);
  return { group };
}

export async function updateGroup(actorId, groupId, patch) {
  const group = await getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can edit group settings.' };
  if (patch.name !== undefined) group.name = patch.name.trim() || group.name;
  if (patch.type !== undefined) group.type = patch.type;
  if (patch.maxMembers !== undefined) {
    const max = Math.min(12, Math.max(2, parseInt(patch.maxMembers) || 6));
    const active = activeIds(group).length;
    if (max < active) return { error: `Max members cannot be below the current ${active} active members.` };
    group.maxMembers = max;
  }
  await saveGroup(group);
  return { group };
}

export async function deleteGroup(actorId, groupId) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can delete the group.' };
  // Delete the invite and the group together so a failure cannot orphan one.
  const batch = writeBatch(db);
  if (group.inviteCode) batch.delete(doc(db, 'invites', group.inviteCode));
  batch.delete(doc(db, GROUPS, groupId));
  await batch.commit();
  return {};
}

export async function leaveGroup(userId, groupId) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'You are not a member.' };
  return { group, member: m }; // balance check is done by the caller (needs computed balances)
}

export function resetAll() {
  // No-op against a real backend; kept so UI calls don't break.
  location.reload();
}

// ---------- user lookup cache ----------
// Receipt/bill screens resolve member ids to names synchronously, so we keep a
// small in-memory cache populated whenever groups are loaded.
const userCache = new Map();

export function cacheUsers(users) {
  users.forEach((u) => { if (u?.id) userCache.set(u.id, u); });
}

export function getDB() {
  // Synchronous shim: UI only uses getDB().users[id] for name/id lookup.
  return {
    users: Object.fromEntries(
      [...userCache.entries()].map(([id, u]) => [id, { name: u.name, email: u.email, photo: u.photo, userNoLabel: u.userNoLabel }])
    ),
  };
}

export async function loadUsersByIds(ids) {
  const missing = ids.filter((id) => !userCache.has(id));
  await Promise.all(missing.map(async (id) => {
    const snap = await getDoc(doc(db, USERS, id));
    if (snap.exists()) {
      // Public document only — income and personalSpends are private.
      const u = snap.data();
      userCache.set(id, {
        id: u.id || id, name: u.name, email: u.email, photo: u.photo, userNoLabel: u.userNoLabel,
      });
    } else {
      userCache.set(id, { id, name: 'Unknown', email: '' });
    }
  }));
}
