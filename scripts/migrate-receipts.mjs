#!/usr/bin/env node
// One-time additive migration for the OCR receipt feature (Feature 2).
//
// Backfills the new charge fields (serviceSen, discountSen, roundingSen) with 0
// and stamps source: 'manual' on existing receipts, so legacy documents keep
// working with the new readers. Dry-run by default; pass --apply to write.
//
// Credentials: FIREBASE_SERVICE_ACCOUNT (path to a JSON key) or
// GOOGLE_APPLICATION_CREDENTIALS. Refuses to run without one.
//
// Uses the Admin SDK (bypasses security rules), same pattern as backfill.mjs.

import { existsSync } from 'node:fs';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const APPLY = process.argv.includes('--apply');
const BATCH_LIMIT = 500; // Firestore hard limit per batch

function loadCredential() {
  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (keyPath) {
    if (!existsSync(keyPath)) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT does not point to an existing file.');
    }
    return cert(JSON.parse(keyPath, 'utf8'));
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return applicationDefault();
  throw new Error(
    'Refusing to run: set FIREBASE_SERVICE_ACCOUNT (path to a service-account JSON) '
    + 'or GOOGLE_APPLICATION_CREDENTIALS.'
  );
}

initializeApp({ credential: loadCredential() });
const db = getFirestore();

// Pure: compute the patched receipts for a group. Returns null when there is
// nothing to change. Only adds missing fields; never rewrites existing values.
function planReceipts(group) {
  const receipts = Array.isArray(group.receipts) ? group.receipts : [];
  let changed = false;
  const next = receipts.map((r) => {
    const patch = {};
    if (r.serviceSen === undefined) { patch.serviceSen = 0; changed = true; }
    if (r.discountSen === undefined) { patch.discountSen = 0; changed = true; }
    if (r.roundingSen === undefined) { patch.roundingSen = 0; changed = true; }
    if (r.source === undefined) { patch.source = 'manual'; changed = true; }
    if (!changed || Object.keys(patch).length === 0) return r;
    return { ...r, ...patch };
  });
  return changed ? next : null;
}

const groupsSnap = await db.collection('groups').get();
let batch = db.batch();
let ops = 0;
let groupsPatched = 0;
let receiptsPatched = 0;

for (const groupDoc of groupsSnap.docs) {
  const group = groupDoc.data();
  const nextReceipts = planReceipts(group);
  if (!nextReceipts) continue;
  groupsPatched += 1;
  receiptsPatched += nextReceipts.length;
  if (APPLY) {
    batch.update(groupDoc.ref, { receipts: nextReceipts });
    ops += 1;
    if (ops >= BATCH_LIMIT) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  }
}
if (APPLY && ops > 0) await batch.commit();

console.log(`${APPLY ? 'Applied' : 'Dry run (pass --apply to write)'}: ${groupsPatched} group(s), ${receiptsPatched} receipt(s) would be patched.`);
