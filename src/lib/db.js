// Firestore-backed data layer. Every function here is async. The UI awaits
// these and then calls refresh() to re-render. Auth is Firebase Auth; user
// profile data (name, income, personalSpends) lives in Firestore.
'use client';

import {
  signInWithEmailAndPassword,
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
  arrayUnion,
  writeBatch,
  deleteField,
} from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { activeIds, adminIds, applyJoin, applyLeave } from './membership.js';
import { splitUserPatch, mergeUser, rootToPrivate } from './users.js';

const USERS = 'users';
const GROUPS = 'groups';
const PRIVATE_DOC = 'profile';

export function uid(prefix = '') {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// ---------- session ----------

function userPrivateRef(userId) {
  return doc(db, USERS, userId, 'private', PRIVATE_DOC);
}

function defaultPublicUser(fbUser) {
  return {
    id: fbUser.uid, name: fbUser.displayName || 'User',
    email: fbUser.email || '', photo: '', lastGroupId: null,
  };
}

// Subscribes to Firebase auth state; cb receives the Firestore user profile
// (or null). Returns an unsubscribe function. On failure cb(null, err).
export function watchUser(cb) {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) { cb(null); return; }
    try {
      const publicRef = doc(db, USERS, fbUser.uid);
      const privateRef = userPrivateRef(fbUser.uid);
      const [pub, priv] = await Promise.all([getDoc(publicRef), getDoc(privateRef)]);

      if (!pub.exists()) {
        // Account created via Firebase Auth but profile doc missing — create both.
        const publicDoc = defaultPublicUser(fbUser);
        const privateDoc = { income: 80000, personalSpends: [] };
        await setDoc(publicRef, publicDoc);
        await setDoc(privateRef, privateDoc);
        cb({ ...publicDoc, ...privateDoc });
        return;
      }

      let publicDoc = pub.data();
      let privateDoc = priv.exists() ? priv.data() : undefined;

      // Lazy migration for documents written before the public/private split.
      if (Object.prototype.hasOwnProperty.call(publicDoc, 'income')
        || Object.prototype.hasOwnProperty.call(publicDoc, 'personalSpends')) {
        const split = rootToPrivate(publicDoc);
        await setDoc(privateRef, split.privateDoc, { merge: true });
        await updateDoc(publicRef, { income: deleteField(), personalSpends: deleteField() });
        publicDoc = split.publicDoc;
        privateDoc = split.privateDoc;
      }

      cb(mergeUser(publicDoc, privateDoc));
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

// ---------- accounts ----------

export async function signUp(name, email, password, photo) {
  if (!name.trim()) return { error: 'Name is required.' };
  const norm = email.trim().toLowerCase();
  if (!norm || !norm.includes('@')) return { error: 'A valid email is required.' };
  if ((password || '').length < 4) return { error: 'Password must be at least 4 characters.' };
  try {
    const cred = await createUserWithEmailAndPassword(auth, norm, password);
    await updateProfile(cred.user, { displayName: name.trim() });
    const user = {
      id: cred.user.uid, name: name.trim(), email: norm, photo: photo || '',
      lastGroupId: null,
    };
    const privateDoc = { income: 80000, personalSpends: [] };
    await setDoc(doc(db, USERS, cred.user.uid), user);
    await setDoc(userPrivateRef(cred.user.uid), privateDoc);
    return { user: { ...user, ...privateDoc } };
  } catch (e) {
    if (e.code === 'auth/email-already-in-use') return { error: 'That email is already signed up.' };
    if (e.code === 'auth/weak-password') return { error: 'Password must be at least 6 characters.' };
    return { error: e.message };
  }
}

export async function login(email, password) {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    const [pub, priv] = await Promise.all([
      getDoc(doc(db, USERS, cred.user.uid)),
      getDoc(userPrivateRef(cred.user.uid)),
    ]);
    const publicDoc = pub.exists()
      ? pub.data()
      : { id: cred.user.uid, name: cred.user.displayName || 'User', email: cred.user.email, photo: '', lastGroupId: null };
    return { user: mergeUser(publicDoc, priv.exists() ? priv.data() : undefined) };
  } catch (e) {
    return { error: 'Wrong email or password.' };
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
    lastGroupId: merged.lastGroupId ?? null,
  });
  return merged;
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
  const groupId = uid('g_');
  const group = {
    id: groupId, name: name.trim(), type: type || 'Other', maxMembers: max,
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

export async function saveGroup(group) {
  await setDoc(doc(db, GROUPS, group.id), group);
}

export async function getGroup(groupId) {
  if (!groupId) return null;
  const snap = await getDoc(doc(db, GROUPS, groupId));
  return snap.exists() ? snap.data() : null;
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
  await saveGroup(res.group);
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
  await saveGroup(res.group);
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
  // Synchronous shim: UI only uses getDB().users[id] for name/email lookup.
  return {
    users: Object.fromEntries(
      [...userCache.entries()].map(([id, u]) => [id, { name: u.name, email: u.email, photo: u.photo }])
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
      userCache.set(id, { id: u.id || id, name: u.name, email: u.email, photo: u.photo });
    } else {
      userCache.set(id, { id, name: 'Unknown', email: '' });
    }
  }));
}
