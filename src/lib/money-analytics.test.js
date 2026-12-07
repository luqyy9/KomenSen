// Analytics tests for the My Money page (Feature 3): totals, time buckets,
// category sums, and who-owes-whom with settlement flags.
import { describe, expect, it } from 'vitest';
import {
  myHouseTotals,
  houseEntries,
  bucketByTime,
  sumByCategory,
  houseTransfers,
} from './store.js';

function makeGroup(overrides = {}) {
  return {
    id: 'g1',
    name: 'Rental House',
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
    ...overrides,
  };
}

const GROUP = makeGroup({
  bills: [
    {
      id: 'b1', type: 'rent', paidBy: 'a', posted: true, date: '2026-11-05',
      totalSen: 100000, mode: 'equal', sharers: ['a', 'b'], shares: { a: 50000, b: 50000 },
    },
    {
      id: 'b2', type: 'electricity', paidBy: 'b', posted: true, date: '2026-12-01',
      totalSen: 20000, mode: 'equal', sharers: ['a', 'b'], shares: { a: 10000, b: 10000 },
    },
  ],
  receipts: [
    {
      id: 'r1', merchant: 'GrabFood', paidBy: 'b', posted: true, date: '2026-12-02',
      category: 'food', items: [{ id: 'i1', name: 'Nasi', qty: 1, unitSen: 5000, claimedBy: ['a', 'b'] }],
      deliverySen: 0, taxSen: 0, shares: { a: 2500, b: 2500 },
    },
    {
      id: 'r2', merchant: 'Tesco', paidBy: 'a', posted: true, date: '2026-12-03',
      items: [{ id: 'i2', name: 'Groceries', qty: 1, unitSen: 4000, claimedBy: ['a', 'b'] }],
      deliverySen: 0, taxSen: 0, shares: { a: 2000, b: 2000 },
    },
  ],
});

describe('myHouseTotals', () => {
  it('computes spent, paid, iOwe and owedToMe for a member', () => {
    const t = myHouseTotals(GROUP, 'a');
    // spent: 50000 + 10000 + 2500 + 2000 = 64500
    expect(t.spent).toBe(64500);
    // paid: rent 100000 + groceries receipt 4000 = 104000
    expect(t.paid).toBe(104000);
    // balance: paid 104000 − spent 64500 = +39500 → owed to a
    expect(t.owedToMe).toBe(39500);
    expect(t.iOwe).toBe(0);
  });

  it('the debtor side', () => {
    const t = myHouseTotals(GROUP, 'b');
    expect(t.spent).toBe(64500);
    expect(t.paid).toBe(25000); // electricity 20000 + food receipt 5000
    expect(t.iOwe).toBe(39500);
    expect(t.owedToMe).toBe(0);
  });

  it('ignores unposted entries', () => {
    const g = makeGroup({
      bills: [{ id: 'b1', type: 'rent', paidBy: 'a', posted: false, date: '2026-12-01', totalSen: 5000, shares: { a: 2500, b: 2500 } }],
    });
    expect(myHouseTotals(g, 'a')).toEqual({ spent: 0, paid: 0, iOwe: 0, owedToMe: 0 });
  });

  it('tolerates receipts without an items array (legacy data)', () => {
    const g = makeGroup({
      receipts: [{ id: 'r1', merchant: 'Legacy', paidBy: 'a', posted: true, date: '2026-12-01', shares: { a: 500, b: 0 } }],
    });
    // spent counts a's share; the payer never owes their own share, so the
    // balance contribution is zero (a paid, a's share is skipped in balances).
    expect(myHouseTotals(g, 'a')).toEqual({ spent: 500, paid: 0, iOwe: 0, owedToMe: 0 });
  });
});

describe('houseEntries', () => {
  it('lists posted bills and receipts with categories and my share', () => {
    const entries = houseEntries(GROUP);
    expect(entries).toHaveLength(4);
    const bill = entries.find((e) => e.id === 'b1');
    expect(bill.category).toBe('rent');
    expect(bill.kind).toBe('bill');
    const receiptNoCat = entries.find((e) => e.id === 'r2');
    expect(receiptNoCat.category).toBe('others'); // legacy receipts default
    const receiptWithCat = entries.find((e) => e.id === 'r1');
    expect(receiptWithCat.category).toBe('food');
  });

  it('skips unposted entries', () => {
    const g = makeGroup({
      bills: [{ id: 'b1', type: 'rent', paidBy: 'a', posted: false, date: '2026-12-01', totalSen: 5000, shares: { a: 2500, b: 2500 } }],
      receipts: [{ id: 'r1', merchant: 'X', paidBy: 'a', posted: false, date: '2026-12-01', items: [], shares: { a: 50, b: 50 } }],
    });
    expect(houseEntries(g)).toHaveLength(0);
  });
});

describe('bucketByTime', () => {
  // Dates in GROUP are fixed (Nov/Dec 2026) but the buckets are relative to
  // "today", so we build a group relative to today for these tests.
  function isoDaysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const recent = makeGroup({
    bills: [
      { id: 'b1', type: 'food', paidBy: 'a', posted: true, date: isoDaysAgo(0), totalSen: 1000, shares: { a: 500, b: 500 } },
      { id: 'b2', type: 'rent', paidBy: 'a', posted: true, date: isoDaysAgo(3), totalSen: 2000, shares: { a: 1000, b: 1000 } },
    ],
    receipts: [
      { id: 'r1', merchant: 'Old', paidBy: 'a', posted: true, date: '2020-01-01', items: [], shares: { a: 4500, b: 4500 } },
    ],
  });

  it('week mode: 7 daily buckets, only in-window entries counted', () => {
    const buckets = bucketByTime(houseEntries(recent), 'a', 'week');
    expect(buckets).toHaveLength(7);
    const sum = buckets.reduce((a, b) => a + b.sen, 0);
    expect(sum).toBe(1500); // 500 + 1000; the 2020 entry is outside
  });

  it('month mode: 30 daily buckets', () => {
    const buckets = bucketByTime(houseEntries(recent), 'a', 'month');
    expect(buckets).toHaveLength(30);
    expect(buckets.reduce((a, b) => a + b.sen, 0)).toBe(1500);
  });

  it('year mode: 12 monthly buckets keyed YYYY-MM', () => {
    const buckets = bucketByTime(houseEntries(recent), 'a', 'year');
    expect(buckets).toHaveLength(12);
    expect(buckets[11].key).toBe(new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0'));
    // both recent entries fall within the 12-month window; the 2020 one doesn't
    expect(buckets.reduce((a, b) => a + b.sen, 0)).toBe(1500);
  });

  it('empty group yields zero buckets without crashing', () => {
    expect(bucketByTime([], 'a', 'week').reduce((a, b) => a + b.sen, 0)).toBe(0);
  });
});

describe('sumByCategory', () => {
  it('sums my spending per category', () => {
    const out = sumByCategory(houseEntries(GROUP), 'a');
    expect(out.rent).toBe(50000);
    expect(out.electricity).toBe(10000);
    expect(out.food).toBe(2500);
    expect(out.others).toBe(2000);
  });
});

describe('houseTransfers', () => {
  it('returns the greedy transfers with settlement flags folded in', () => {
    const g = makeGroup({
      bills: [
        { id: 'b1', type: 'rent', paidBy: 'a', posted: true, date: '2026-12-01', totalSen: 10000, shares: { a: 5000, b: 5000 } },
      ],
      settlements: [
        { id: 's1', from: 'b', to: 'a', amountSen: 5000, paidByDebtor: true, confirmedByCreditor: false },
      ],
    });
    const transfers = houseTransfers(g);
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({ from: 'b', to: 'a', amountSen: 5000, paidByDebtor: true, confirmedByCreditor: false });
  });

  it('shows a new transfer after an earlier confirmed settlement', () => {
    const g = makeGroup({
      bills: [
        { id: 'b1', type: 'rent', paidBy: 'a', posted: true, date: '2026-11-01', totalSen: 10000, shares: { a: 5000, b: 5000 } },
        { id: 'b2', type: 'food', paidBy: 'a', posted: true, date: '2026-12-01', totalSen: 6000, shares: { a: 3000, b: 3000 } },
      ],
      settlements: [
        // The earlier 5000 debt was settled and confirmed: balances() folds it
        // in, so only the new 3000 remains as a transfer with fresh flags.
        { id: 's1', from: 'b', to: 'a', amountSen: 5000, paidByDebtor: true, confirmedByCreditor: true },
      ],
    });
    expect(houseTransfers(g)).toEqual([
      { from: 'b', to: 'a', amountSen: 3000, paidByDebtor: false, confirmedByCreditor: false },
    ]);
  });

  it('ignores a stale open settlement whose amount no longer matches', () => {
    const g = makeGroup({
      bills: [
        { id: 'b1', type: 'rent', paidBy: 'a', posted: true, date: '2026-12-01', totalSen: 6000, shares: { a: 3000, b: 3000 } },
      ],
      settlements: [
        // Open claim for 5000, but the current transfer is only 3000: stale.
        { id: 's1', from: 'b', to: 'a', amountSen: 5000, paidByDebtor: true, confirmedByCreditor: false },
      ],
    });
    expect(houseTransfers(g)).toEqual([
      { from: 'b', to: 'a', amountSen: 3000, paidByDebtor: false, confirmedByCreditor: false },
    ]);
  });

  it('no transfers when everyone is square', () => {
    expect(houseTransfers(makeGroup())).toEqual([]);
  });
});
