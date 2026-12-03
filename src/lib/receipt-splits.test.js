// Split calculation tests for receipts with the full charge set
// (tax/service/discount/rounding prorated proportionally, exact integer sums).
import { describe, expect, it } from 'vitest';
import { computeReceiptSharesFor, receiptTotal, prorateCharge } from './store.js';

function makeReceipt(overrides = {}) {
  return {
    id: 'r1',
    merchant: 'Test',
    paidBy: 'a',
    date: '2026-12-01',
    items: [
      { id: 'i1', name: 'Nasi kandar', qty: 1, unitSen: 1200, claimedBy: ['a'] },
      { id: 'i2', name: 'Mee goreng', qty: 1, unitSen: 900, claimedBy: ['b'] },
    ],
    deliverySen: 0,
    packagingSen: 0,
    taxSen: 0,
    serviceSen: 0,
    discountSen: 0,
    roundingSen: 0,
    sharedMode: 'equal',
    customShares: {},
    posted: false,
    ...overrides,
  };
}

describe('receiptTotal', () => {
  it('adds items plus positive charges and subtracts the discount', () => {
    const r = makeReceipt({ taxSen: 100, serviceSen: 200, roundingSen: 5, discountSen: 50 });
    expect(receiptTotal(r)).toBe(1200 + 900 + 100 + 200 + 5 - 50);
  });

  it('ignores absent charge fields (legacy receipts keep working)', () => {
    const legacy = {
      items: [{ id: 'i1', name: 'X', qty: 2, unitSen: 500, claimedBy: ['a'] }],
      deliverySen: 100,
      packagingSen: 50,
      taxSen: 30,
    };
    expect(receiptTotal(legacy)).toBe(1000 + 100 + 50 + 30);
  });
});

describe('computeReceiptSharesFor with prorated charges', () => {
  it('splits charges proportionally to item subtotals and sums exactly', () => {
    // a: 1200, b: 900. Net charges 148 sen prorated 4:3 → floors 84/63, the
    // leftover sen goes to the largest remainder (a). Final: 1285 / 963 = 2248.
    const r = makeReceipt({ taxSen: 62, serviceSen: 100, discountSen: 14 });
    const calc = computeReceiptSharesFor(r, ['a', 'b']);
    expect(calc.shares.a + calc.shares.b).toBe(receiptTotal(r));
    expect(calc.shares.a).toBe(1285);
    expect(calc.shares.b).toBe(963);
  });

  it('shares always sum exactly to the total for odd amounts', () => {
    const r = makeReceipt({
      items: [
        { id: 'i1', name: 'A', qty: 1, unitSen: 1001, claimedBy: ['a', 'b', 'c'] },
      ],
      taxSen: 33,
      roundingSen: 1,
    });
    const calc = computeReceiptSharesFor(r, ['a', 'b', 'c']);
    expect(calc.shares.a + calc.shares.b + calc.shares.c).toBe(receiptTotal(r));
  });

  it('a member with no items pays none of the charges', () => {
    const r = makeReceipt({ taxSen: 100 });
    const calc = computeReceiptSharesFor(r, ['a', 'b', 'c']);
    expect(calc.shares.c).toBe(0);
    expect(calc.shares.a + calc.shares.b).toBe(receiptTotal(r));
  });

  it('reports unclaimed items', () => {
    const r = makeReceipt({
      items: [
        { id: 'i1', name: 'A', qty: 1, unitSen: 500, claimedBy: ['a'] },
        { id: 'i2', name: 'B', qty: 1, unitSen: 500, claimedBy: [] },
      ],
    });
    const calc = computeReceiptSharesFor(r, ['a', 'b']);
    expect(calc.unclaimed.map((i) => i.id)).toEqual(['i2']);
  });

  it('per-item custom amounts override the equal split and sum exactly', () => {
    const r = makeReceipt({
      items: [
        {
          id: 'i1',
          name: 'Shared pizza',
          qty: 1,
          unitSen: 2500,
          claimedBy: ['a', 'b', 'c'],
          customAmounts: { a: 1000, b: 1000, c: 500 },
        },
      ],
      taxSen: 100,
    });
    const calc = computeReceiptSharesFor(r, ['a', 'b', 'c']);
    expect(calc.itemSub.a).toBe(1000);
    expect(calc.itemSub.b).toBe(1000);
    expect(calc.itemSub.c).toBe(500);
    // tax prorated 2:2:1 → 40/40/20
    expect(calc.shares).toEqual({ a: 1040, b: 1040, c: 520 });
  });

  it('a discount can fully offset a member with a small share', () => {
    // a has 1200 items, b 900; discount 2700 cancels b's whole share.
    const r = makeReceipt({ discountSen: 2100 });
    const calc = computeReceiptSharesFor(r, ['a', 'b']);
    expect(calc.shares.a + calc.shares.b).toBe(receiptTotal(r));
    expect(calc.shares.b).toBeGreaterThanOrEqual(0);
  });
});

describe('prorateCharge', () => {
  it('distributes a positive charge with largest-remainder exactness', () => {
    const itemSub = { a: 300, b: 300, c: 101 };
    const out = prorateCharge(100, itemSub, ['a', 'b', 'c']);
    expect(out.a + out.b + out.c).toBe(100);
    // 300:300:101 → floors 34:34:11, leftovers 21 → largest remainders first
    expect(out).toEqual({ a: 43, b: 43, c: 14 });
  });

  it('distributes a negative charge (discount) exactly', () => {
    const itemSub = { a: 600, b: 400 };
    const out = prorateCharge(-101, itemSub, ['a', 'b']);
    expect(out.a + out.b).toBe(-101);
    expect(out.a).toBeLessThanOrEqual(0);
    expect(out.b).toBeLessThanOrEqual(0);
  });

  it('returns zeros when the charge is zero or no one has items', () => {
    expect(prorateCharge(0, { a: 100 }, ['a'])).toEqual({ a: 0 });
    expect(prorateCharge(100, { a: 0, b: 0 }, ['a', 'b'])).toEqual({ a: 0, b: 0 });
  });
});
