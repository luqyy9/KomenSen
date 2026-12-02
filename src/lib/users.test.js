import { describe, expect, it } from 'vitest';
import { splitUserPatch, mergeUser, rootToPrivate } from './users.js';

describe('splitUserPatch', () => {
  it('sends income and personalSpends to the private patch', () => {
    const patch = { name: 'A', income: 123, personalSpends: [{ id: 'p' }] };
    const { publicPatch, privatePatch } = splitUserPatch(patch);

    expect(publicPatch).toEqual({ name: 'A' });
    expect(privatePatch).toEqual({ income: 123, personalSpends: [{ id: 'p' }] });
  });

  it('keeps public-only and private-only patches separate', () => {
    expect(splitUserPatch({ lastGroupId: 'g1' })).toEqual({
      publicPatch: { lastGroupId: 'g1' },
      privatePatch: {},
    });
    expect(splitUserPatch({ income: 0 })).toEqual({
      publicPatch: {},
      privatePatch: { income: 0 },
    });
  });

  it('treats any other key as public', () => {
    const { publicPatch, privatePatch } = splitUserPatch({ name: 'A', email: 'a@b.c', photo: 'x' });
    expect(publicPatch).toEqual({ name: 'A', email: 'a@b.c', photo: 'x' });
    expect(privatePatch).toEqual({});
  });
});

describe('mergeUser', () => {
  it('takes public fields from the public doc and finances from the private doc', () => {
    expect(mergeUser({ name: 'A' }, { income: 123 })).toEqual({
      name: 'A',
      income: 123,
      personalSpends: [],
    });
  });

  it('keeps personal spends from the private doc', () => {
    const spends = [{ id: 'p', sen: 500 }];
    expect(mergeUser({ name: 'A' }, { income: 456, personalSpends: spends })).toEqual({
      name: 'A',
      income: 456,
      personalSpends: spends,
    });
  });

  it('defaults income and personalSpends when the private doc is missing', () => {
    expect(mergeUser({ name: 'A' }, undefined)).toEqual({
      name: 'A',
      income: 80000,
      personalSpends: [],
    });
  });

  it('private values win over stale root fields on the public doc', () => {
    expect(mergeUser({ name: 'A', income: 999, personalSpends: [{ id: 'old' }] }, { income: 123 })).toEqual({
      name: 'A',
      income: 123,
      personalSpends: [],
    });
  });
});

describe('rootToPrivate', () => {
  it('strips finances from the public doc and puts them in the private doc', () => {
    const input = { id: 'u', name: 'A', income: 123, personalSpends: [], lastGroupId: 'g' };
    const { publicDoc, privateDoc } = rootToPrivate(input);

    expect(publicDoc).toEqual({ id: 'u', name: 'A', lastGroupId: 'g' });
    expect(publicDoc).not.toHaveProperty('income');
    expect(publicDoc).not.toHaveProperty('personalSpends');
    expect(privateDoc).toEqual({ income: 123, personalSpends: [] });
  });

  it('applies defaults when the root fields are absent', () => {
    const { privateDoc } = rootToPrivate({ id: 'u', name: 'A' });
    expect(privateDoc).toEqual({ income: 80000, personalSpends: [] });
  });

  it('does not mutate the input document', () => {
    const input = { id: 'u', name: 'A', income: 123, personalSpends: [{ id: 'p' }] };
    const snapshot = JSON.parse(JSON.stringify(input));
    rootToPrivate(input);
    expect(input).toEqual(snapshot);
  });
});
