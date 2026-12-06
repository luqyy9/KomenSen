// Removal-guard tests: a member with an unsettled balance cannot be removed
// without a warning, and removal must keep their history attributable.
import { describe, expect, it } from 'vitest';
import { balances } from './store.js';
import { activeIds, formerIds, applyLeave } from './membership.js';

function makeGroup(overrides = {}) {
  return {
    id: 'g1',
    name: 'House',
    maxMembers: 6,
    members: [
      { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
      { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
      { userId: 'c', role: 'member', moveIn: '2026-01-01', moveOut: null },
    ],
    activeMemberIds: ['a', 'b', 'c'],
    formerMemberIds: [],
    adminIds: ['a'],
    receipts: [],
    bills: [],
    settlements: [],
    daysHome: {},
    ...overrides,
  };
}

// The warning the UI shows before removal is driven by this value.
function removalWarningBalance(group, userId) {
  return balances(group)[userId] || 0;
}

describe('removal guard: balance at removal time', () => {
  it('is zero when the member owes nothing', () => {
    const group = makeGroup();
    expect(removalWarningBalance(group, 'b')).toBe(0);
  });

  it('is positive when the house still owes the member (they paid a bill)', () => {
    const group = makeGroup({
      bills: [
        {
          id: 'b1',
          type: 'rent',
          paidBy: 'b',
          posted: true,
          date: '2026-01-05',
          totalSen: 30000,
          mode: 'equal',
          sharers: ['a', 'b', 'c'],
          shares: { a: 10000, b: 10000, c: 10000 },
        },
      ],
    });
    expect(removalWarningBalance(group, 'b')).toBe(20000);
  });

  it('is negative when the member still owes the house', () => {
    const group = makeGroup({
      bills: [
        {
          id: 'b1',
          type: 'rent',
          paidBy: 'a',
          posted: true,
          date: '2026-01-05',
          totalSen: 30000,
          mode: 'equal',
          sharers: ['a', 'b', 'c'],
          shares: { a: 10000, b: 10000, c: 10000 },
        },
      ],
    });
    expect(removalWarningBalance(group, 'b')).toBe(-10000);
  });
});

describe('removal guard: history is kept after removal', () => {
  const groupWithHistory = makeGroup({
    bills: [
      {
        id: 'b1',
        type: 'rent',
        paidBy: 'a',
        posted: true,
        date: '2026-01-05',
        totalSen: 30000,
        mode: 'equal',
        sharers: ['a', 'b', 'c'],
        shares: { a: 10000, b: 10000, c: 10000 },
      },
    ],
  });

  it('applyLeave keeps the member record with a move-out date', () => {
    const res = applyLeave(groupWithHistory, 'b', '2026-02-01');
    expect(res.error).toBeUndefined();
    const rec = res.group.members.find((m) => m.userId === 'b');
    expect(rec.moveOut).toBe('2026-02-01');
    expect(activeIds(res.group)).not.toContain('b');
    expect(formerIds(res.group)).toContain('b');
  });

  it('the removed member is still in balances() — their past shares stay computable', () => {
    const res = applyLeave(groupWithHistory, 'b', '2026-02-01');
    expect(balances(res.group)).toHaveProperty('b', -10000);
  });

  it('removal does not mutate the input group', () => {
    const before = JSON.stringify(groupWithHistory);
    applyLeave(groupWithHistory, 'b', '2026-02-01');
    expect(JSON.stringify(groupWithHistory)).toBe(before);
  });
});
