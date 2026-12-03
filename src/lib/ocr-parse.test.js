import { describe, expect, it } from 'vitest';
import { parseReceipt, computeMismatch } from './ocr-parse.js';

const RECEIPT_TEXT = `
MYRAH KOPITIAM SDN BHD
NO 12, JALAN KLANG LAMA
TAX INVOICE NO: A-0421
25/12/2026 14:32

Nasi kandar ayam    12.00
Mee goreng          10.50
2 x Teh ais          3.00
Kopi O               1.50

SUBTOTAL            27.00
SST 6%               1.62
SERVICE 10%          2.70
DISCOUNT            -1.00
ROUNDING             0.08
TOTAL               30.40

THANK YOU PLEASE COME AGAIN
`;

function parseText(text) {
  return parseReceipt({ text, confidence: 0.95 });
}

describe('parseReceipt', () => {
  it('parses merchant, date, items and charges from a clean Malaysian receipt', () => {
    const r = parseText(RECEIPT_TEXT);
    expect(r.unreadable).toBe(false);
    expect(r.merchant).toBe('MYRAH KOPITIAM SDN BHD');
    expect(r.date).toBe('2026-12-25');
    expect(r.items).toEqual([
      { name: 'Nasi kandar ayam', qty: 1, unitSen: 1200 },
      { name: 'Mee goreng', qty: 1, unitSen: 1050 },
      { name: 'Teh ais', qty: 2, unitSen: 150 },
      { name: 'Kopi O', qty: 1, unitSen: 150 },
    ]);
    expect(r.subtotalSen).toBe(2700);
    expect(r.taxSen).toBe(162);
    expect(r.serviceSen).toBe(270);
    expect(r.discountSen).toBe(100);
    expect(r.roundingSen).toBe(8);
    expect(r.totalSen).toBe(3040);
  });

  it('returns unreadable when there is no text at all', () => {
    const r = parseReceipt(null);
    expect(r.unreadable).toBe(true);
  });

  it('returns unreadable when nothing recognizable can be extracted', () => {
    const r = parseText('___\n,,,,\n???');
    expect(r.unreadable).toBe(true);
    expect(r.reason).toBeTruthy();
  });

  it('returns unreadable when average line confidence is very low (blurry image)', () => {
    const r = parseReceipt({
      lines: RECEIPT_TEXT.trim().split('\n').map((text) => ({ text, confidence: 0.2 })),
      confidence: 0.2,
    });
    expect(r.unreadable).toBe(true);
    expect(r.reason).toMatch(/blur/i);
  });

  it('accepts plain text (manual paste) and line arrays from the sidecar', () => {
    const fromText = parseText('KEDAI RUNCIT\nMaggi 2.50\nTOTAL 2.50');
    const fromLines = parseReceipt({
      lines: ['KEDAI RUNCIT', 'Maggi 2.50', 'TOTAL 2.50'].map((text) => ({ text, confidence: 0.9 })),
    });
    expect(fromText.items).toEqual(fromLines.items);
    expect(fromLines.items[0].name).toBe('Maggi');
  });

  it('parses qty-prefixed lines ("2 x RM5.00") with per-unit price', () => {
    const r = parseText('RESTORAN\n2 x RM5.00 Ayam\nTOTAL 10.00');
    expect(r.items[0]).toEqual({ name: 'Ayam', qty: 2, unitSen: 500 });
  });

  it('supports ISO dates too', () => {
    const r = parseText('SHOP\n2026-01-31\nItem 1.00\nTOTAL 1.00');
    expect(r.date).toBe('2026-01-31');
  });
});

describe('computeMismatch', () => {
  it('is zero when items + charges equal the stated total', () => {
    const r = parseText(RECEIPT_TEXT);
    // items 2700 + SST 162 + service 270 + rounding 8 − discount 100 = 3040
    const m = computeMismatch(r);
    expect(m.itemsSen).toBe(2700);
    expect(m.mismatchSen).toBe(0);
  });

  it('is zero when everything adds up', () => {
    const r = parseText('SHOP\nItem A 10.00\nItem B 5.00\nSST 0.90\nTOTAL 15.90');
    const m = computeMismatch(r);
    expect(m.mismatchSen).toBe(0);
  });

  it('falls back to the computed total when the receipt has no TOTAL line', () => {
    const r = parseText('SHOP\nItem A 10.00');
    const m = computeMismatch(r);
    expect(m.totalSen).toBe(m.expectedSen);
    expect(m.mismatchSen).toBe(0);
  });

  it('flags when the stated total differs from items + charges', () => {
    const r = parseText('SHOP\nItem A 10.00\nTOTAL 12.00');
    const m = computeMismatch(r);
    expect(m.mismatchSen).toBe(200);
  });
});
