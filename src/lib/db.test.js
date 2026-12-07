import { beforeEach, describe, expect, it, vi } from 'vitest';

const firestoreState = vi.hoisted(() => ({
  docs: new Map(),
  transactionGets: [],
  transactionWrites: [],
}));

vi.mock('./firebase.js', () => ({ auth: {}, db: {} }));

vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: vi.fn(),
  onAuthStateChanged: vi.fn((_auth, callback) => {
    queueMicrotask(() => callback({ uid: 'auth-1', displayName: 'Aina', email: 'aina@example.com' }));
    return () => {};
  }),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock('firebase/firestore', () => {
  const snapshot = (data) => ({
    exists: () => data !== undefined,
    data: () => data,
  });
  const documentRef = (path) => ({ kind: 'document', path, id: path.split('/').at(-1) });
  return {
    arrayUnion: vi.fn(),
    collection: vi.fn((_db, name) => ({ kind: 'collection', path: name })),
    deleteDoc: vi.fn(),
    deleteField: vi.fn(),
    doc: vi.fn((...args) => {
      if (args.length === 1 && args[0].kind === 'collection') {
        return documentRef(`${args[0].path}/generated-id`);
      }
      return documentRef(args.slice(1).join('/'));
    }),
    getDoc: vi.fn(async (ref) => snapshot(firestoreState.docs.get(ref.path))),
    getDocs: vi.fn(async () => ({ empty: true, docs: [] })),
    query: vi.fn((...args) => ({ kind: 'query', args })),
    runTransaction: vi.fn(async (_db, updateFunction) => {
      const writes = [];
      const transaction = {
        get: async (ref) => {
          firestoreState.transactionGets.push(ref.kind);
          if (ref.kind !== 'document') throw new Error('Transactions only read document references.');
          return snapshot(firestoreState.docs.get(ref.path));
        },
        set: (ref, data) => writes.push({ type: 'set', ref, data }),
        update: (ref, data) => writes.push({ type: 'update', ref, data }),
      };
      const result = await updateFunction(transaction);
      for (const write of writes) {
        firestoreState.transactionWrites.push(write.ref.path);
        const previous = firestoreState.docs.get(write.ref.path) || {};
        firestoreState.docs.set(
          write.ref.path,
          write.type === 'update' ? { ...previous, ...write.data } : write.data
        );
      }
      return result;
    }),
    setDoc: vi.fn(),
    updateDoc: vi.fn(),
    where: vi.fn(),
    writeBatch: vi.fn(),
  };
});

import { createUserWithEmailAndPassword } from 'firebase/auth';
import { getDoc } from 'firebase/firestore';
import { confirmTransfer, getProfile, markTransferPaid, signUp, watchUser } from './db.js';

describe('profile provisioning', () => {
  beforeEach(() => {
    firestoreState.docs.clear();
    firestoreState.transactionGets.length = 0;
    firestoreState.transactionWrites.length = 0;
  });

  it('creates the profile, private data, and auth mapping in one document-only transaction', async () => {
    const user = await new Promise((resolve) => {
      watchUser((profile) => {
        if (profile) resolve(profile);
      });
    });

    expect(user.id).toBe('U00001');
    expect(firestoreState.transactionGets).toEqual(['document', 'document']);
    expect(firestoreState.transactionWrites).toEqual([
      'counters/userNo',
      'users/U00001',
      'users/U00001/private/profile',
      'userLookups/auth-1',
    ]);
    expect(firestoreState.docs.get('userLookups/auth-1')).toEqual({ userId: 'U00001' });
  });
});

describe('getProfile', () => {
  beforeEach(() => {
    firestoreState.docs.clear();
    firestoreState.transactionGets.length = 0;
    firestoreState.transactionWrites.length = 0;
  });

  it('merges the public user doc and the private profile doc', async () => {
    firestoreState.docs.set('users/u1', { id: 'u1', name: 'Aina' });
    firestoreState.docs.set('users/u1/private/profile', {
      income: 50000,
      personalSpends: [{ id: 'p1', name: 'Coffee', sen: 1500, date: '2026-12-07' }],
    });

    const profile = await getProfile('u1');

    expect(profile).toEqual({
      id: 'u1',
      name: 'Aina',
      income: 50000,
      personalSpends: [{ id: 'p1', name: 'Coffee', sen: 1500, date: '2026-12-07' }],
    });
  });

  it('falls back to the default income and empty spends when docs are missing', async () => {
    const profile = await getProfile('u404');

    expect(profile.income).toBe(80000);
    expect(profile.personalSpends).toEqual([]);
  });
});

describe('account error messages', () => {
  it('rejects a password shorter than the provider-enforced minimum (6) without calling Firebase', async () => {
    const result = await signUp('Aina', 'short@example.com', 'abc12', '');

    expect(result.error).toMatch(/at least 6 characters/i);
    expect(createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('explains a Firestore permission denial instead of echoing the raw error', async () => {
    createUserWithEmailAndPassword.mockResolvedValueOnce({
      user: { uid: 'auth-perm', displayName: null, email: 'perm@example.com' },
    });
    getDoc.mockRejectedValueOnce(Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' }
    ));

    const result = await signUp('Aina', 'perm@example.com', 'secret', '');

    expect(result.error).toMatch(/permissions/i);
    expect(result.error).not.toMatch(/Missing or insufficient/);
  });
});

describe('settlement actions', () => {
  beforeEach(() => {
    firestoreState.docs.clear();
    firestoreState.transactionGets.length = 0;
    firestoreState.transactionWrites.length = 0;
  });

  // Shape copied from tests/rules/firestore.rules.test.js seedGroup().
  function seedGroup(overrides = {}) {
    return {
      id: 'g1',
      name: 'Rental House',
      type: 'Other',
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

  it('markTransferPaid updates the stale open record for the pair to the current amount', async () => {
    firestoreState.docs.set('groups/g1', seedGroup({
      settlements: [{ id: 's_old', from: 'b', to: 'a', amountSen: 9999, paidByDebtor: true, confirmedByCreditor: false }],
    }));

    const result = await markTransferPaid('g1', { from: 'b', to: 'a', amountSen: 3000 });

    expect(result).toEqual({});
    const group = firestoreState.docs.get('groups/g1');
    const openRecords = group.settlements.filter(
      (s) => s.from === 'b' && s.to === 'a' && s.paidByDebtor && !s.confirmedByCreditor
    );
    expect(openRecords).toHaveLength(1);
    expect(openRecords[0]).toMatchObject({
      id: 's_old',
      amountSen: 3000,
      paidByDebtor: true,
      confirmedByCreditor: false,
    });
  });

  it('markTransferPaid never touches confirmed records for the pair', async () => {
    firestoreState.docs.set('groups/g1', seedGroup({
      settlements: [
        { id: 's_conf', from: 'b', to: 'a', amountSen: 5000, paidByDebtor: true, confirmedByCreditor: true },
        { id: 's_old', from: 'b', to: 'a', amountSen: 9999, paidByDebtor: true, confirmedByCreditor: false },
      ],
    }));

    const result = await markTransferPaid('g1', { from: 'b', to: 'a', amountSen: 3000 });

    expect(result).toEqual({});
    const settlements = firestoreState.docs.get('groups/g1').settlements;
    expect(settlements.find((s) => s.id === 's_conf')).toEqual({
      id: 's_conf',
      from: 'b',
      to: 'a',
      amountSen: 5000,
      paidByDebtor: true,
      confirmedByCreditor: true,
    });
    expect(settlements.find((s) => s.id === 's_old')).toMatchObject({
      amountSen: 3000,
      paidByDebtor: true,
      confirmedByCreditor: false,
    });
  });

  it('confirmTransfer confirms a matching open record', async () => {
    firestoreState.docs.set('groups/g1', seedGroup({
      settlements: [{ id: 's_1', from: 'b', to: 'a', amountSen: 3000, paidByDebtor: true, confirmedByCreditor: false }],
    }));

    const result = await confirmTransfer('g1', { from: 'b', to: 'a', amountSen: 3000 });

    expect(result).toEqual({});
    expect(firestoreState.docs.get('groups/g1').settlements[0].confirmedByCreditor).toBe(true);
  });

  it('confirmTransfer reports an error when no matching open record exists', async () => {
    firestoreState.docs.set('groups/g1', seedGroup());

    const result = await confirmTransfer('g1', { from: 'b', to: 'a', amountSen: 3000 });

    expect(result).toEqual({ error: expect.any(String) });
    expect(firestoreState.docs.get('groups/g1').settlements).toEqual([]);
  });
});
