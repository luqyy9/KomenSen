import { describe, expect, it } from 'vitest';
import { mergeConcurrentGroup } from './group-concurrency.js';

describe('mergeConcurrentGroup', () => {
  it('keeps independently added ledger records and concurrent settlement flags', () => {
    const sharedBill = { id: 'b0', totalSen: 1000 };
    const sharedReceipt = { id: 'r0', merchant: 'Shared' };
    const original = {
      id: 'G00001',
      name: 'House',
      bills: [sharedBill],
      receipts: [sharedReceipt],
      settlements: [{
        id: 's0',
        from: 'a',
        to: 'b',
        amountSen: 1000,
        paidByDebtor: false,
        confirmedByCreditor: false,
      }],
      daysHome: { a: 2 },
    };
    const current = {
      ...original,
      name: 'Latest name',
      bills: [sharedBill, { id: 'b2', totalSen: 2000 }],
      receipts: [sharedReceipt, { id: 'r2', merchant: 'Current' }],
      settlements: [{ ...original.settlements[0], paidByDebtor: true }],
      daysHome: { a: 2, b: 3 },
    };
    const submitted = {
      ...original,
      bills: [sharedBill, { id: 'b1', totalSen: 1000 }],
      receipts: [sharedReceipt, { id: 'r1', merchant: 'Submitted' }],
      settlements: [{
        id: 's0',
        from: 'a',
        to: 'b',
        amountSen: 1000,
        paidByDebtor: false,
        confirmedByCreditor: true,
      }],
    };

    expect(mergeConcurrentGroup(current, original, submitted)).toEqual({
      id: 'G00001',
      name: 'Latest name',
      bills: [sharedBill, { id: 'b2', totalSen: 2000 }, { id: 'b1', totalSen: 1000 }],
      receipts: [sharedReceipt, { id: 'r2', merchant: 'Current' }, { id: 'r1', merchant: 'Submitted' }],
      settlements: [{
        id: 's0',
        from: 'a',
        to: 'b',
        amountSen: 1000,
        paidByDebtor: true,
        confirmedByCreditor: true,
      }],
      daysHome: { a: 2, b: 3 },
    });
  });
});
