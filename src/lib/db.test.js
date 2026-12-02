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
import { signUp, watchUser } from './db.js';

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

    expect(user.id).toBe('Ugenerated-id');
    expect(firestoreState.transactionGets).toEqual(['document']);
    expect(firestoreState.transactionWrites).toEqual([
      'users/Ugenerated-id',
      'users/Ugenerated-id/private/profile',
      'userLookups/auth-1',
    ]);
    expect(firestoreState.docs.get('userLookups/auth-1')).toEqual({ userId: 'Ugenerated-id' });
  });
});

describe('account error messages', () => {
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
