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
} from 'firebase/firestore';
import { auth, db } from './firebase.js';

const USERS = 'users';
const GROUPS = 'groups';

export function uid(prefix = '') {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// ---------- session ----------

// Subscribes to Firebase auth state; cb receives the Firestore user profile
// (or null). Returns an unsubscribe function.
export function watchUser(cb) {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) { cb(null); return; }
    const snap = await getDoc(doc(db, USERS, fbUser.uid));
    if (!snap.exists()) {
      // Account created via Firebase Auth but profile doc missing — create it.
      const user = {
        id: fbUser.uid, name: fbUser.displayName || 'User',
        email: fbUser.email || '', photo: '',
        income: 80000, personalSpends: [], lastGroupId: null,
      };
      await setDoc(doc(db, USERS, fbUser.uid), user);
      cb(user);
      return;
    }
    cb(snap.data());
  });
}

export function currentUser() {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;
  // Synchronous best-effort read used for render gating; callers get the
  // authoritative profile via watchUser.
  return { id: fbUser.uid, name: fbUser.displayName || 'User', email: fbUser.email || '', photo: '', income: 80000, personalSpends: [], lastGroupId: null };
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
      income: 80000, personalSpends: [], lastGroupId: null,
    };
    await setDoc(doc(db, USERS, cred.user.uid), user);
    return { user };
  } catch (e) {
    if (e.code === 'auth/email-already-in-use') return { error: 'That email is already signed up.' };
    if (e.code === 'auth/weak-password') return { error: 'Password must be at least 6 characters.' };
    return { error: e.message };
  }
}

export async function login(email, password) {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    const snap = await getDoc(doc(db, USERS, cred.user.uid));
    return { user: snap.exists() ? snap.data() : { id: cred.user.uid, name: cred.user.displayName || 'User', email: cred.user.email, income: 80000, personalSpends: [], lastGroupId: null } };
  } catch (e) {
    return { error: 'Wrong email or password.' };
  }
}

export async function updateUser(userId, patch) {
  await updateDoc(doc(db, USERS, userId), patch);
  const snap = await getDoc(doc(db, USERS, userId));
  return snap.data();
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
    receipts: [], bills: [], settlements: [], daysHome: {},
  };
  await setDoc(doc(db, GROUPS, groupId), group);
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
  // Fetch all groups and filter client-side: groups are few and the members
  // array has no indexable per-user field in Firestore without array-contains
  // on an exact match — array-contains works, but we also need moveOut state.
  const snap = await getDocs(collection(db, GROUPS));
  return snap.docs.map((d) => d.data()).filter((g) => g.members.some((m) => m.userId === userId));
}

export function isFull(group) {
  return group.members.length >= group.maxMembers;
}

export async function findGroupByCode(code) {
  const norm = (code || '').trim().toUpperCase();
  if (!norm) return null;
  const snap = await getDocs(query(collection(db, GROUPS), where('inviteCode', '==', norm)));
  return snap.empty ? null : snap.docs[0].data();
}

export async function joinByCode(user, code, moveIn) {
  const group = await findGroupByCode(code);
  if (!group) return { error: 'Invalid invite code.' };
  if (group.members.some((m) => m.userId === user.id)) return { error: 'You are already in this group.' };
  if (isFull(group)) return { error: `"${group.name}" is full (${group.maxMembers} members).` };
  group.members.push({ userId: user.id, role: 'member', moveIn: moveIn || todayISO(), moveOut: null });
  await saveGroup(group);
  await updateUser(user.id, { lastGroupId: group.id });
  return { group };
}

export async function addByEmail(actorId, groupId, email, moveIn) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can add members.' };
  const norm = email.trim().toLowerCase();
  const snap = await getDocs(query(collection(db, USERS), where('email', '==', norm)));
  if (snap.empty) return { error: 'No account with that email yet — share the invite code instead.' };
  const user = snap.docs[0].data();
  if (group.members.some((m) => m.userId === user.id)) return { error: 'Already a member.' };
  if (isFull(group)) return { error: `"${group.name}" is full (${group.maxMembers} members).` };
  group.members.push({ userId: user.id, role: 'member', moveIn: moveIn || todayISO(), moveOut: null });
  await saveGroup(group);
  return { group };
}

export async function regenerateCode(actorId, groupId) {
  const group = await getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can regenerate the code.' };
  group.inviteCode = makeCode();
  await saveGroup(group);
  return { group };
}

export function isAdmin(group, userId) {
  const m = group.members.find((x) => x.userId === userId);
  return !!m && m.role === 'admin';
}

export async function setRole(actorId, groupId, userId, role) {
  const group = await getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can change roles.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  m.role = role;
  await saveGroup(group);
  return { group };
}

// Removes a member from active life but keeps their record with a move-out
// date, so shares in old bills/receipts stay intact and stay computable.
export async function removeMember(actorId, groupId, userId) {
  const group = await getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can remove members.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  if (m.moveOut) return { error: 'Already moved out.' };
  m.moveOut = todayISO();
  await saveGroup(group);
  return { group };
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
    if (max < group.members.length) return { error: `Max members cannot be below the current ${group.members.length} members.` };
    group.maxMembers = max;
  }
  await saveGroup(group);
  return { group };
}

export async function deleteGroup(actorId, groupId) {
  const group = await getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can delete the group.' };
  await deleteDoc(doc(db, GROUPS, groupId));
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
      [...userCache.entries()].map(([id, u]) => [id, { name: u.name, email: u.email, photo: u.photo, income: u.income, personalSpends: u.personalSpends || [] }])
    ),
  };
}

export async function loadUsersByIds(ids) {
  const missing = ids.filter((id) => !userCache.has(id));
  await Promise.all(missing.map(async (id) => {
    const snap = await getDoc(doc(db, USERS, id));
    if (snap.exists()) userCache.set(id, snap.data());
    else userCache.set(id, { id, name: 'Unknown', email: '' });
  }));
}
