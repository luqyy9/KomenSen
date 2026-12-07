import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as db from '../../lib/db.js';
import SettleTab from './SettleTab.jsx';

vi.mock('../../lib/db.js', () => ({
  getDB: () => ({ users: { a: { name: 'A' }, b: { name: 'B' } } }),
  markTransferPaid: vi.fn(async () => ({})),
  confirmTransfer: vi.fn(async () => ({})),
}));

// One posted bill paid by a: a is owed 5000 sen, b owes 5000 sen, so the
// single house transfer is b → a for 5000 sen (RM50.00).
function makeGroup(overrides = {}) {
  return {
    id: 'g1',
    name: 'Rental House',
    members: [
      { userId: 'a', role: 'admin', moveIn: '2026-01-01', moveOut: null },
      { userId: 'b', role: 'member', moveIn: '2026-01-01', moveOut: null },
    ],
    receipts: [],
    bills: [
      { id: 'b1', type: 'rent', paidBy: 'a', posted: true, date: '2026-12-01', totalSen: 10000, shares: { a: 5000, b: 5000 } },
    ],
    settlements: [],
    ...overrides,
  };
}

describe('SettleTab', () => {
  it('renders the house transfer and lets the debtor mark it paid', async () => {
    const g = makeGroup();
    const refresh = vi.fn();
    render(<SettleTab me={{ id: 'a' }} group={g} bal={{ a: 5000, b: -5000 }} refresh={refresh} />);

    // One transfer card: "B → A" with RM50.00.
    const card = screen.getByText(/B → A/).closest('.card');
    expect(within(card).getByText('RM50.00')).toBeInTheDocument();
    const mark = screen.getByRole('button', { name: 'B taps "Mark paid"' });
    expect(mark).toBeEnabled();

    fireEvent.click(mark);

    expect(db.markTransferPaid).toHaveBeenCalledWith('g1', { from: 'b', to: 'a', amountSen: 5000 });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('lets the creditor confirm an open transfer and blocks re-marking it paid', async () => {
    const g = makeGroup({
      settlements: [
        { from: 'b', to: 'a', amountSen: 5000, paidByDebtor: true, confirmedByCreditor: false },
      ],
    });
    const refresh = vi.fn();
    render(<SettleTab me={{ id: 'a' }} group={g} bal={{ a: 5000, b: -5000 }} refresh={refresh} />);

    const mark = screen.getByRole('button', { name: 'B taps "Mark paid"' });
    expect(mark).toBeDisabled();
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeEnabled();

    fireEvent.click(confirm);

    expect(db.confirmTransfer).toHaveBeenCalledWith('g1', { from: 'b', to: 'a', amountSen: 5000 });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});
