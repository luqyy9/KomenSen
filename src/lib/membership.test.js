import { describe, expect, it } from 'vitest';
import {
  activeIds,
  formerIds,
  adminIds,
  isFull,
  applyJoin,
  applyLeave,
  applyRejoin,
} from './membership.js';

function makeGroup(overrides = {}) {
  return {
    id: 'g1',
    name: 'House',
    maxMembers: 6,
    members: [
      { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
      { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
    ],
    activeMemberIds: ['a', 'b'],
    formerMemberIds: [],
    adminIds: ['a'],
    ...overrides,
  };
}

describe('activeIds / formerIds / adminIds', () => {
  it('reads the stored arrays when present', () => {
    const group = makeGroup({ activeMemberIds: ['a'], formerMemberIds: ['b'], adminIds: ['a'] });
    expect(activeIds(group)).toEqual(['a']);
    expect(formerIds(group)).toEqual(['b']);
    expect(adminIds(group)).toEqual(['a']);
  });

  it('falls back to the member records for legacy groups', () => {
    const group = makeGroup({
      activeMemberIds: undefined,
      formerMemberIds: undefined,
      adminIds: undefined,
      members: [
        { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
        { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: '2026-06-01' },
      ],
    });
    expect(activeIds(group)).toEqual(['a']);
    expect(formerIds(group)).toEqual(['b']);
    expect(adminIds(group)).toEqual(['a']);
  });
});

describe('isFull', () => {
  it('ignores moved-out members when counting capacity', () => {
    const group = makeGroup({
      maxMembers: 6,
      members: [
        { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
        { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
        { userId: 'c', role: 'member', moveIn: '2026-01-01', moveOut: null },
        { userId: 'd', role: 'member', moveIn: '2026-01-01', moveOut: null },
        { userId: 'e', role: 'member', moveIn: '2026-01-01', moveOut: '2026-06-01' },
        { userId: 'f', role: 'member', moveIn: '2026-01-01', moveOut: '2026-06-01' },
      ],
      activeMemberIds: ['a', 'b', 'c', 'd'],
      formerMemberIds: ['e', 'f'],
    });
    expect(isFull(group)).toBe(false);
  });

  it('is full when every active slot is taken', () => {
    const group = makeGroup({
      maxMembers: 2,
      activeMemberIds: ['a', 'b'],
    });
    expect(isFull(group)).toBe(true);
  });
});

describe('applyJoin', () => {
  it('adds the member record and active id without touching former ids', () => {
    const group = makeGroup({ formerMemberIds: ['z'] });
    const res = applyJoin(group, { id: 'c', name: 'C' }, '2026-07-01');

    expect(res.error).toBeUndefined();
    expect(res.group.activeMemberIds).toEqual(['a', 'b', 'c']);
    expect(res.group.formerMemberIds).toEqual(['z']);
    expect(res.group.members).toHaveLength(3);
    expect(res.group.members[2]).toEqual({
      userId: 'c',
      role: 'member',
      moveIn: '2026-07-01',
      moveOut: null,
    });
  });

  it('rejects a user who is already active', () => {
    const res = applyJoin(makeGroup(), { id: 'a' }, '2026-07-01');
    expect(res.error).toBeTruthy();
    expect(res.group).toBeUndefined();
  });

  it('rejects a former member', () => {
    const group = makeGroup({ formerMemberIds: ['c'] });
    const res = applyJoin(group, { id: 'c' }, '2026-07-01');
    expect(res.error).toMatch(/lived here before|former|admin/i);
  });

  it('rejects a full house', () => {
    const group = makeGroup({ maxMembers: 2 });
    const res = applyJoin(group, { id: 'c' }, '2026-07-01');
    expect(res.error).toMatch(/full/i);
  });

  it('does not mutate the input group', () => {
    const group = makeGroup();
    const snapshot = JSON.parse(JSON.stringify(group));
    applyJoin(group, { id: 'c' }, '2026-07-01');
    expect(group).toEqual(snapshot);
  });
});

describe('applyLeave', () => {
  it('moves the member to former ids and keeps their record', () => {
    const group = makeGroup({
      members: [
        { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
        { userId: 'b', role: 'admin', moveIn: '2026-01-01', moveOut: null },
      ],
      activeMemberIds: ['a', 'b'],
      adminIds: ['a', 'b'],
    });

    const res = applyLeave(group, 'b', '2026-08-01');

    expect(res.error).toBeUndefined();
    expect(res.group.activeMemberIds).toEqual(['a']);
    expect(res.group.formerMemberIds).toEqual(['b']);
    expect(res.group.adminIds).toEqual(['a']);
    expect(res.group.members).toHaveLength(2);
    expect(res.group.members.find((m) => m.userId === 'b')).toEqual({
      userId: 'b',
      role: 'member',
      moveIn: '2026-01-01',
      moveOut: '2026-08-01',
    });
  });

  it('refuses when the leaver is the last admin and others remain active', () => {
    const res = applyLeave(makeGroup(), 'a', '2026-08-01');
    expect(res.error).toBe('Promote another admin before you leave.');
    expect(res.group).toBeUndefined();
  });

  it('allows the last admin to leave when nobody else is active', () => {
    const group = makeGroup({ activeMemberIds: ['a'], formerMemberIds: [] });
    const res = applyLeave(group, 'a', '2026-08-01');
    expect(res.error).toBeUndefined();
    expect(res.group.activeMemberIds).toEqual([]);
    expect(res.group.formerMemberIds).toEqual(['a']);
  });

  it('does not mutate the input group', () => {
    const group = makeGroup({
      activeMemberIds: ['a', 'b'],
      adminIds: ['a', 'b'],
    });
    const snapshot = JSON.parse(JSON.stringify(group));
    applyLeave(group, 'b', '2026-08-01');
    expect(group).toEqual(snapshot);
  });
});

describe('applyRejoin', () => {
  it('moves the user back from former to active and clears moveOut', () => {
    const group = makeGroup({
      members: [
        { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
        { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: '2026-06-01' },
      ],
      activeMemberIds: ['a'],
      formerMemberIds: ['b'],
    });

    const res = applyRejoin(group, 'b', '2026-09-01');

    expect(res.error).toBeUndefined();
    expect(res.group.activeMemberIds).toEqual(['a', 'b']);
    expect(res.group.formerMemberIds).toEqual([]);
    expect(res.group.members.find((m) => m.userId === 'b').moveOut).toBe(null);
  });

  it('rejects a user who is already active', () => {
    const res = applyRejoin(makeGroup(), 'a', '2026-09-01');
    expect(res.error).toBeTruthy();
  });

  it('rejects a full house', () => {
    const group = makeGroup({
      maxMembers: 2,
      activeMemberIds: ['a', 'b'],
      formerMemberIds: ['c'],
    });
    const res = applyRejoin(group, 'c', '2026-09-01');
    expect(res.error).toMatch(/full/i);
  });

  it('does not mutate the input group', () => {
    const group = makeGroup({ activeMemberIds: ['a'], formerMemberIds: ['b'] });
    const snapshot = JSON.parse(JSON.stringify(group));
    applyRejoin(group, 'b', '2026-09-01');
    expect(group).toEqual(snapshot);
  });
});
