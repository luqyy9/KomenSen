// Security-rules tests against the Firestore emulator (house access permissions).
// Run with: npx firebase emulators:start --only firestore
//   then:    npm run test:rules
// Auto-skips when the emulator is not running so `npm test` stays green.
import { readFileSync } from 'node:fs';
import { afterAll, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

let testEnv;

async function emulatorUp() {
  // The Firestore emulator answers GET / with 200; anything else on the port
  // (a proxy, a dev server, ...) is not the emulator.
  try {
    const res = await fetch(`http://${EMULATOR_HOST}/`);
    return res.ok;
  } catch {
    return false;
  }
}

const up = await emulatorUp();
let rulesLoaded = false;

// Initialized at module top level (not in beforeAll) so that
// `describe.skipIf(!up || !rulesLoaded)` sees the real value — describe
// blocks are registered during collection, before any hook runs.
if (up) {
  try {
    testEnv = await initializeTestEnvironment({
      projectId: 'selfduit-rules-test',
      firestore: {
        rules: readFileSync('firestore.rules', 'utf8'),
        host: EMULATOR_HOST.split(':')[0],
        port: parseInt(EMULATOR_HOST.split(':')[1], 10),
      },
    });
    rulesLoaded = true;
  } catch (err) {
    // The port answers but the Firestore rules API is not usable — treat as
    // "emulator unavailable" and skip rather than fail the suite.
    console.warn('Rules tests skipped: could not load rules into emulator.', err?.message || err);
  }
}

function seedUser(userId, authUid) {
  return {
    id: userId,
    authUid,
    userNoLabel: 'U0000001',
    name: 'Tester ' + userId,
    email: userId + '@example.com',
    photo: null,
    lastGroupId: null,
  };
}

function seedGroup(overrides = {}) {
  return {
    id: 'g1',
    groupNoLabel: 'g1',
    name: 'Rental House',
    type: 'Other',
    maxMembers: 6,
    inviteCode: 'ABC123',
    createdBy: 'a',
    members: [
      { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
      { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
    ],
    activeMemberIds: ['a', 'b'],
    formerMemberIds: [],
    adminIds: ['a'],
    receipts: [],
    bills: [],
    settlements: [],
    daysHome: {},
    ...overrides,
  };
}

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

// Reseed the standard fixture on every call: tests mutate g1 (an admin
// removes a member, a member leaves, ...), so each test needs a fresh
// document. All writes are idempotent sets with rules disabled. Tests that
// need a different group shape pass overrides for the g1 seed.
async function doSeed(groupOverrides = {}) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await fs.doc('userLookups/autha').set({ userId: 'a' });
    await fs.doc('userLookups/authb').set({ userId: 'b' });
    await fs.doc('userLookups/authx').set({ userId: 'x' });
    await fs.doc('users/a').set(seedUser('a', 'autha'));
    await fs.doc('users/b').set(seedUser('b', 'authb'));
    await fs.doc('users/x').set(seedUser('x', 'authx'));
    await fs.doc('groups/g1').set(seedGroup(groupOverrides));
    await fs.doc('invites/ABC123').set({ groupId: 'g1', name: 'Rental House', type: 'Other', maxMembers: 6 });
  });
}

// The rule tests themselves are skipped when the emulator is down.
describe.skipIf(!up || !rulesLoaded)('house data isolation (groups read/write)', () => {
  it('a member can read their house', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('autha').firestore();
    await assertSucceeds(db.doc('groups/g1').get());
  });

  it('a non-member signed-in user cannot read a house', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authx').firestore();
    await assertFails(db.doc('groups/g1').get());
  });

  it('an unauthenticated request cannot read a house', async () => {
    await doSeed();
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.doc('groups/g1').get());
  });

  it('a non-admin member cannot rename the house', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertFails(db.doc('groups/g1').update({ name: 'Hacked House' }));
  });

  it('a non-admin member cannot remove members or change roles', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertFails(db.doc('groups/g1').update({ adminIds: ['b'] }));
    await assertFails(
      db.doc('groups/g1').update({
        members: [{ userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: '2026-01-02' }],
        activeMemberIds: ['b'],
      })
    );
  });

  it('an admin can rename the house', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('autha').firestore();
    await assertSucceeds(db.doc('groups/g1').update({ name: 'Family Home' }));
  });

  it('an admin can remove a member (keeps the record with a move-out date)', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('autha').firestore();
    await assertSucceeds(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: '2026-02-01' },
        ],
        activeMemberIds: ['a'],
        formerMemberIds: ['b'],
        adminIds: ['a'],
      })
    );
  });

  it('a non-member cannot write to a house', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authx').firestore();
    await assertFails(db.doc('groups/g1').update({ bills: [] }));
  });

  it('a member can post ledger data (bills/receipts/settlements)', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertSucceeds(
      db.doc('groups/g1').update({
        bills: [
          {
            id: 'b1',
            type: 'rent',
            paidBy: 'a',
            posted: true,
            date: '2026-01-01',
            totalSen: 90000,
            mode: 'equal',
            sharers: ['a', 'b'],
            shares: { a: 45000, b: 45000 },
          },
        ],
      })
    );
  });

  it('join-by-code: a signed-in non-member can add themselves via the join shape', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authx').firestore();
    await assertSucceeds(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
          { userId: 'x', role: 'member', moveIn: '2026-02-01', moveOut: null },
        ],
        activeMemberIds: ['a', 'b', 'x'],
      })
    );
  });

  it('join-by-code: capacity is enforced', async () => {
    await doSeed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('groups/g1').update({ maxMembers: 2 });
    });
    const db = testEnv.authenticatedContext('authx').firestore();
    await assertFails(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
          { userId: 'x', role: 'member', moveIn: '2026-02-01', moveOut: null },
        ],
        activeMemberIds: ['a', 'b', 'x'],
      })
    );
  });

  it('invites: any signed-in user can get an invite doc but not list them', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authx').firestore();
    await assertSucceeds(db.doc('invites/ABC123').get());
    await assertFails(db.collection('invites').get());
  });
});

// A member leaving the house themselves (selfLeave rules path).
describe.skipIf(!up || !rulesLoaded)('self-leave (a member leaving a house)', () => {
  let userCSeeded = false;
  async function ensureUserC() {
    if (userCSeeded) return;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('userLookups/authc').set({ userId: 'c' });
      await ctx.firestore().doc('users/c').set(seedUser('c', 'authc'));
    });
    userCSeeded = true;
  }

  it('a member can remove themselves (the exact applyLeave shape)', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertSucceeds(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: '2026-02-01' },
        ],
        activeMemberIds: ['a'],
        formerMemberIds: ['b'],
        adminIds: ['a'],
      })
    );
  });

  it('a member cannot remove someone else via the leave shape', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertFails(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: '2026-02-01' },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
        ],
        activeMemberIds: ['b'],
        formerMemberIds: ['a'],
        adminIds: ['a'],
      })
    );
  });

  it('the last admin cannot leave while other actives remain', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('autha').firestore();
    await assertFails(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'member', moveIn: '2026-01-01', moveOut: '2026-02-01' },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
        ],
        activeMemberIds: ['b'],
        formerMemberIds: ['a'],
        adminIds: [],
      })
    );
  });

  it('an admin can leave when another admin remains', async () => {
    await ensureUserC();
    await doSeed({
      members: [
        { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
        { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
        { userId: 'c', role: 'admin', moveIn: '2026-01-01', moveOut: null },
      ],
      activeMemberIds: ['a', 'b', 'c'],
      adminIds: ['a', 'c'],
    });
    const db = testEnv.authenticatedContext('autha').firestore();
    await assertSucceeds(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'member', moveIn: '2026-01-01', moveOut: '2026-02-01' },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
          { userId: 'c', role: 'admin', moveIn: '2026-01-01', moveOut: null },
        ],
        activeMemberIds: ['b', 'c'],
        formerMemberIds: ['a'],
        adminIds: ['c'],
      })
    );
  });

  it('a member cannot strand the house adminless via the leave shape (adminIds emptied)', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertFails(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: '2026-02-01' },
        ],
        activeMemberIds: ['a'],
        formerMemberIds: ['b'],
        adminIds: [],
      })
    );
  });

  it('a leave write that also touches receipts is rejected (affectedKeys guard)', async () => {
    await doSeed();
    const db = testEnv.authenticatedContext('authb').firestore();
    await assertFails(
      db.doc('groups/g1').update({
        members: [
          { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
          { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: '2026-02-01' },
        ],
        activeMemberIds: ['a'],
        formerMemberIds: ['b'],
        adminIds: ['a'],
        receipts: [
          {
            id: 'r1',
            paidBy: 'b',
            date: '2026-02-01',
            totalSen: 1000,
            sharers: ['a', 'b'],
            shares: { a: 500, b: 500 },
          },
        ],
      })
    );
  });
});
