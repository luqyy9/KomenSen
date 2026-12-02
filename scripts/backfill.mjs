#!/usr/bin/env node
// One-time Firestore backfill for the Phase 0 data model.
//
// Adds activeMemberIds / formerMemberIds / adminIds to every group, creates the
// invites/{code} documents, and moves root user income/personalSpends into
// users/{uid}/private/profile. Dry-run by default; pass --apply to write.
//
// Credentials: FIREBASE_SERVICE_ACCOUNT (path to a JSON key) or
// GOOGLE_APPLICATION_CREDENTIALS. Refuses to run without one.
//
// This script uses the Admin SDK, which bypasses security rules. It is safe to
// run before the new rules deploy, and it is the required step before them.

import { existsSync, readFileSync } from 'node:fs';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const APPLY = process.argv.includes('--apply');
const BATCH_LIMIT = 500; // Firestore hard limit per batch

function loadCredential() {
  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (keyPath) {
    if (!existsSync(keyPath)) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT does not point to an existing file.');
    }
    return cert(JSON.parse(readFileSync(keyPath, 'utf8')));
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return applicationDefault();
  throw new Error(
    'Refusing to run: set FIREBASE_SERVICE_ACCOUNT (path to a service-account JSON) '
    + 'or GOOGLE_APPLICATION_CREDENTIALS.'
  );
}

initializeApp({ credential: loadCredential() });
const db = getFirestore();

function sameIds(current, next) {
  return Array.isArray(current)
    && current.length === next.length
    && current.every((id, i) => id === next[i]);
}

// Pure: compute the three arrays from the member history. Also promotes the
// earliest active member when a populated house has no active admin.
function planGroup(group) {
  const members = Array.isArray(group.members) ? group.members : [];
  const active = members.filter((m) => !m.moveOut);
  const activeMemberIds = active.map((m) => m.userId);
  const formerMemberIds = members.filter((m) => m.moveOut).map((m) => m.userId);
  let adminIds = active.filter((m) => m.role === 'admin').map((m) => m.userId);

  let repaired = false;
  let nextMembers = members;
  if (adminIds.length === 0 && activeMemberIds.length > 0) {
    // Never leave a populated house with no admin — nobody could administer it.
    const earliest = active[0];
    adminIds = [earliest.userId];
    nextMembers = members.map((m) => (m.userId === earliest.userId ? { ...m, role: 'admin' } : m));
    repaired = true;
  }

  const patch = { activeMemberIds, formerMemberIds, adminIds };
  if (repaired) patch.members = nextMembers;

  const changed = repaired
    || !sameIds(group.activeMemberIds, activeMemberIds)
    || !sameIds(group.formerMemberIds, formerMemberIds)
    || !sameIds(group.adminIds, adminIds);

  return { patch, changed, repaired, activeCount: activeMemberIds.length, inviteCode: group.inviteCode };
}

function planUser(data) {
  const hasIncome = Object.prototype.hasOwnProperty.call(data, 'income');
  const hasSpends = Object.prototype.hasOwnProperty.call(data, 'personalSpends');
  if (!hasIncome && !hasSpends) return null;
  return {
    income: hasIncome ? data.income : 80000,
    personalSpends: hasSpends ? data.personalSpends : [],
  };
}

async function main() {
  const [groupSnap, inviteSnap, userSnap] = await Promise.all([
    db.collection('groups').get(),
    db.collection('invites').get(),
    db.collection('users').get(),
  ]);

  const existingInvites = new Set(inviteSnap.docs.map((d) => d.id));
  const groupWrites = [];
  const inviteWrites = [];
  const warnings = [];
  let groupsWithNoActiveMembers = 0;

  groupSnap.docs.forEach((docSnap) => {
    const plan = planGroup(docSnap.data());
    if (plan.activeCount === 0) groupsWithNoActiveMembers += 1;
    if (plan.repaired) warnings.push(docSnap.id);
    if (plan.changed) groupWrites.push({ ref: docSnap.ref, patch: plan.patch });

    const code = plan.inviteCode;
    if (code && !existingInvites.has(code)) {
      inviteWrites.push({
        ref: db.collection('invites').doc(code),
        data: {
          groupId: docSnap.id,
          name: docSnap.data().name,
          type: docSnap.data().type,
          maxMembers: docSnap.data().maxMembers,
        },
      });
      existingInvites.add(code); // a second group must not reuse the same code
    }
  });

  const userWrites = [];
  const lookupWrites = [];
  userSnap.docs.forEach((docSnap) => {
    const data = docSnap.data();
    const authUid = data.authUid || docSnap.id;
    const userId = data.id || docSnap.id;
    lookupWrites.push({
      ref: db.collection('userLookups').doc(authUid),
      data: { userId },
    });

    const privateDoc = planUser(data);
    if (privateDoc) {
      userWrites.push({
        publicRef: docSnap.ref,
        privateRef: db.collection('users').doc(docSnap.id).collection('private').doc('profile'),
        privateDoc,
      });
    }
  });

  const writeOps = groupWrites.length + inviteWrites.length + userWrites.length * 2 + lookupWrites.length;

  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY RUN (no writes; pass --apply to write)'}`);
  console.log(`Groups scanned: ${groupSnap.size}`);
  console.log(`Groups updated: ${groupWrites.length}`);
  console.log(`Invites created: ${inviteWrites.length}`);
  console.log(`Users migrated: ${userWrites.length}`);
  console.log(`User lookups created or updated: ${lookupWrites.length}`);
  console.log(`Admin repairs: ${warnings.length}`);
  console.log(`Groups with no active members: ${groupsWithNoActiveMembers}`);
  if (warnings.length) {
    console.log('Admin repair warnings (group ids):');
    warnings.forEach((id) => console.log(`  - ${id}: promoted the earliest active member`));
  }
  console.log(`Pending document writes: ${writeOps}`);

  if (!APPLY) {
    console.log('Dry run complete. Nothing was written.');
    return;
  }

  const ops = [];
  groupWrites.forEach(({ ref, patch }) => ops.push({ kind: 'set', ref, data: patch, merge: true }));
  inviteWrites.forEach(({ ref, data }) => ops.push({ kind: 'set', ref, data, merge: false }));
  lookupWrites.forEach(({ ref, data }) => ops.push({ kind: 'set', ref, data, merge: true }));
  userWrites.forEach(({ publicRef, privateRef, privateDoc }) => {
    ops.push({ kind: 'set', ref: privateRef, data: privateDoc, merge: true });
    ops.push({
      kind: 'update',
      ref: publicRef,
      data: { income: FieldValue.delete(), personalSpends: FieldValue.delete() },
    });
  });

  let committed = 0;
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    ops.slice(i, i + BATCH_LIMIT).forEach((op) => {
      if (op.kind === 'set') batch.set(op.ref, op.data, { merge: op.merge });
      else batch.update(op.ref, op.data);
    });
    await batch.commit();
    committed += Math.min(BATCH_LIMIT, ops.length - i);
  }
  console.log(`Writes committed: ${committed}`);
}

main().catch((err) => {
  console.error(`Backfill failed: ${err.message}`);
  process.exitCode = 1;
});
