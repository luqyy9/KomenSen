import { describe, expect, it } from 'vitest';
import { RM, toSen, splitEqual, splitByWeights, daysInclusive, daysUntil } from './money.js';

describe('RM', () => {
  it('formats sen as ringgit with two decimals', () => {
    expect(RM(0)).toBe('RM0.00');
    expect(RM(1234)).toBe('RM12.34');
    expect(RM(-50)).toBe('RM-0.50');
  });
});

describe('toSen', () => {
  it('parses formatted ringgit strings', () => {
    expect(toSen('RM12.34')).toBe(1234);
    expect(toSen('RM 1,234.50')).toBe(123450);
    expect(toSen('0.07')).toBe(7);
  });

  it('returns 0 for unparseable input', () => {
    expect(toSen('')).toBe(0);
    expect(toSen('abc')).toBe(0);
    expect(toSen(null)).toBe(0);
  });
});

describe('splitEqual', () => {
  it('distributes leftover sen so shares sum to the total', () => {
    const shares = splitEqual(100, 3);
    expect(shares).toEqual([34, 33, 33]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('handles zero and single participants', () => {
    expect(splitEqual(0, 3)).toEqual([0, 0, 0]);
    expect(splitEqual(999, 1)).toEqual([999]);
  });
});

describe('splitByWeights', () => {
  it('splits proportionally without losing sen', () => {
    const shares = splitByWeights(1000, [1, 1, 2]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(shares[2]).toBeGreaterThan(shares[0]);
  });

  it('returns zeros when weights are unusable', () => {
    expect(splitByWeights(500, [0, 0])).toEqual([0, 0]);
    expect(splitByWeights(500, [])).toEqual([]);
  });
});

describe('daysInclusive', () => {
  it('counts both endpoints', () => {
    expect(daysInclusive('2026-12-01', '2026-12-01')).toBe(1);
    expect(daysInclusive('2026-12-01', '2026-12-05')).toBe(5);
  });

  it('returns 0 when a date is missing or reversed', () => {
    expect(daysInclusive('', '2026-12-05')).toBe(0);
    expect(daysInclusive('2026-12-05', '2026-12-01')).toBe(0);
  });
});

describe('daysUntil', () => {
  it('counts days from today to a due date', () => {
    expect(daysUntil('2026-12-10', '2026-12-01')).toBe(9);
    expect(daysUntil('2026-12-01', '2026-12-01')).toBe(0);
    expect(daysUntil('2026-11-29', '2026-12-01')).toBe(-2);
  });

  it('returns Infinity without a due date', () => {
    expect(daysUntil('', '2026-12-01')).toBe(Infinity);
  });
});
