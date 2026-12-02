// Fake backend on localStorage. Everything behind these functions can be
// swapped for real API calls later without touching the UI code.
'use client';

const DB_KEY = 'selfduit_db_v2';
const SESSION_KEY = 'selfduit_session_v2';

export function uid(prefix = '') {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// Not real security — a prototype stand-in for a server-side hash.
function hashPw(pw) {
  return btoa(unescape(encodeURIComponent('selfduit:' + pw)));
}

function emptyDB() {
  return { users: {}, groups: {} };
}

export function getDB() {
  if (typeof window === 'undefined') return emptyDB();
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* fall through */ }
  return emptyDB();
}

export function setDB(db) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

// ---------- session ----------

export function currentUser() {
  if (typeof window === 'undefined') return null;
  const id = localStorage.getItem(SESSION_KEY);
  if (!id) return null;
  return getDB().users[id] || null;
}

function startSession(userId) {
  localStorage.setItem(SESSION_KEY, userId);
}

export function logout() {
  localStorage.removeItem(SESSION_KEY);
}

// ---------- accounts ----------

export function signUp(name, email, password, photo) {
  const db = getDB();
  const norm = email.trim().toLowerCase();
  if (!name.trim()) return { error: 'Name is required.' };
  if (!norm || !norm.includes('@')) return { error: 'A valid email is required.' };
  if ((password || '').length < 4) return { error: 'Password must be at least 4 characters.' };
  if (Object.values(db.users).some((u) => u.email === norm)) return { error: 'That email is already signed up.' };
  const user = {
    id: uid('u_'), name: name.trim(), email: norm,
    password: hashPw(password), photo: photo || '', income: 80000, personalSpends: [], lastGroupId: null,
  };
  db.users[user.id] = user;
  setDB(db);
  startSession(user.id);
  return { user };
}

export function login(email, password) {
  const db = getDB();
  const user = Object.values(db.users).find((u) => u.email === email.trim().toLowerCase());
  if (!user || user.password !== hashPw(password)) return { error: 'Wrong email or password.' };
  startSession(user.id);
  return { user };
}

export function updateUser(userId, patch) {
  const db = getDB();
  db.users[userId] = { ...db.users[userId], ...patch };
  setDB(db);
  return db.users[userId];
}

// ---------- groups ----------

function makeCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += alphabet[Math.floor(Math.random() * alphabet.length)];
  return c;
}

export function createGroup(user, { name, type, maxMembers }) {
  const db = getDB();
  if (!name.trim()) return { error: 'Group name is required.' };
  const max = Math.min(12, Math.max(2, parseInt(maxMembers) || 6));
  const group = {
    id: uid('g_'), name: name.trim(), type: type || 'Other', maxMembers: max,
    inviteCode: makeCode(), createdBy: user.id,
    members: [{ userId: user.id, role: 'admin', moveIn: todayISO(), moveOut: null }],
    receipts: [], bills: [], settlements: [], daysHome: {},
  };
  db.groups[group.id] = group;
  setDB(db);
  updateUser(user.id, { lastGroupId: group.id });
  return { group };
}

export function saveGroup(group) {
  const db = getDB();
  db.groups[group.id] = group;
  setDB(db);
}

export function getGroup(groupId) {
  return getDB().groups[groupId] || null;
}

export function groupsForUser(userId) {
  return Object.values(getDB().groups).filter((g) => g.members.some((m) => m.userId === userId));
}

export function isFull(group) {
  return group.members.length >= group.maxMembers;
}

export function findGroupByCode(code) {
  const norm = (code || '').trim().toUpperCase();
  if (!norm) return null;
  return Object.values(getDB().groups).find((g) => g.inviteCode === norm) || null;
}

export function joinByCode(user, code, moveIn) {
  const group = findGroupByCode(code);
  if (!group) return { error: 'Invalid invite code.' };
  if (group.members.some((m) => m.userId === user.id)) return { error: 'You are already in this group.' };
  if (isFull(group)) return { error: `"${group.name}" is full (${group.maxMembers} members).` };
  group.members.push({ userId: user.id, role: 'member', moveIn: moveIn || todayISO(), moveOut: null });
  saveGroup(group);
  updateUser(user.id, { lastGroupId: group.id });
  return { group };
}

export function addByEmail(actorId, groupId, email, moveIn) {
  const db = getDB();
  const group = db.groups[groupId];
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can add members.' };
  const norm = email.trim().toLowerCase();
  const user = Object.values(db.users).find((u) => u.email === norm);
  if (!user) return { error: 'No account with that email yet — share the invite code instead.' };
  if (group.members.some((m) => m.userId === user.id)) return { error: 'Already a member.' };
  if (isFull(group)) return { error: `"${group.name}" is full (${group.maxMembers} members).` };
  group.members.push({ userId: user.id, role: 'member', moveIn: moveIn || todayISO(), moveOut: null });
  saveGroup(group);
  return { group };
}

export function regenerateCode(actorId, groupId) {
  const group = getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  if (!isAdmin(group, actorId)) return { error: 'Only admins can regenerate the code.' };
  group.inviteCode = makeCode();
  saveGroup(group);
  return { group };
}

export function isAdmin(group, userId) {
  const m = group.members.find((x) => x.userId === userId);
  return !!m && m.role === 'admin';
}

export function setRole(actorId, groupId, userId, role) {
  const group = getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can change roles.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  m.role = role;
  saveGroup(group);
  return { group };
}

// Removes a member from active life but keeps their record with a move-out
// date, so shares in old bills/receipts stay intact and stay computable.
export function removeMember(actorId, groupId, userId) {
  const group = getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can remove members.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  if (m.moveOut) return { error: 'Already moved out.' };
  m.moveOut = todayISO();
  saveGroup(group);
  return { group };
}

export function setMoveDates(groupId, userId, { moveIn, moveOut }) {
  const group = getGroup(groupId);
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'Member not found.' };
  if (moveIn !== undefined) m.moveIn = moveIn;
  if (moveOut !== undefined) m.moveOut = moveOut || null;
  saveGroup(group);
  return { group };
}

export function updateGroup(actorId, groupId, patch) {
  const group = getGroup(groupId);
  if (!isAdmin(group, actorId)) return { error: 'Only admins can edit group settings.' };
  if (patch.name !== undefined) group.name = patch.name.trim() || group.name;
  if (patch.type !== undefined) group.type = patch.type;
  if (patch.maxMembers !== undefined) {
    const max = Math.min(12, Math.max(2, parseInt(patch.maxMembers) || 6));
    if (max < group.members.length) return { error: `Max members cannot be below the current ${group.members.length} members.` };
    group.maxMembers = max;
  }
  saveGroup(group);
  return { group };
}

export function deleteGroup(actorId, groupId) {
  const db = getDB();
  const group = db.groups[groupId];
  if (!isAdmin(group, actorId)) return { error: 'Only admins can delete the group.' };
  delete db.groups[groupId];
  setDB(db);
  return {};
}

export function leaveGroup(userId, groupId) {
  const group = getGroup(groupId);
  if (!group) return { error: 'Group not found.' };
  const m = group.members.find((x) => x.userId === userId);
  if (!m) return { error: 'You are not a member.' };
  return { group, member: m }; // balance check is done by the caller (needs computed balances)
}

function todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export function resetAll() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(SESSION_KEY);
  location.reload();
}
