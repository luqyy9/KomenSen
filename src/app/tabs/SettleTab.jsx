'use client';

import React from 'react';
import { RM } from '../../lib/money.js';
import { computeSettlements, MEMBERS, ME } from '../../lib/store.js';

export default function SettleTab({ state, update, bal }) {
  // Transfers are always derived from current balances — never stored,
  // so the list can never drift out of sync with what people owe.
  const transfers = computeSettlements(bal);

  const getFlag = (from, to, field) =>
    state.settlements.find((s) => s.from === from && s.to === to)?.[field] || false;

  const setFlag = (t, field) =>
    update((st) => {
      let rec = st.settlements.find((s) => s.from === t.from && s.to === t.to);
      if (!rec) {
        rec = { id: 's' + Math.random().toString(36).slice(2, 8), from: t.from, to: t.to, amountSen: t.amountSen, paidByDebtor: false, confirmedByCreditor: false };
        st.settlements.push(rec);
      }
      rec[field] = true;
    });

  const anySettled = state.settlements.filter((s) => s.paidByDebtor && s.confirmedByCreditor).length;

  return (
    <div>
      <h2>Settle</h2>
      <p className="muted small">All receipts and bills are netted into one balance per person. The largest debtor pays the largest creditor to minimise transfers. No real payments are processed.</p>

      <h3>Balances</h3>
      <div className="card">
        {MEMBERS.map((m) => (
          <div key={m} className="row">
            <span>{m === state.me ? m + ' (me)' : m}</span>
            <strong className={bal[m] > 0 ? 'pos' : bal[m] < 0 ? 'neg' : ''}>{RM(bal[m])}</strong>
          </div>
        ))}
      </div>

      <h3>Transfers</h3>
      {transfers.length === 0 && <p className="muted small">Everyone is settled. 🎉</p>}
      {transfers.map((t) => {
        const paid = getFlag(t.from, t.to, 'paidByDebtor');
        const confirmed = getFlag(t.from, t.to, 'confirmedByCreditor');
        return (
          <div key={t.from + '>' + t.to} className="card">
            <div className="row">
              <strong>{t.from} → {t.to}</strong>
              <strong>{RM(t.amountSen)}</strong>
            </div>
            <div className="row btnrow">
              <button className={'btn pick' + (paid ? ' selected' : '')}
                onClick={() => setFlag(t, 'paidByDebtor')}
                disabled={paid}>
                {t.from === ME ? 'Mark paid' : `${t.from} taps "Mark paid"`}
              </button>
              <button className={'btn pick' + (confirmed ? ' selected' : '')}
                onClick={() => setFlag(t, 'confirmedByCreditor')}
                disabled={!paid || confirmed}>
                {t.to === ME ? 'Confirm' : `${t.to} taps "Confirm"`}
              </button>
            </div>
            {paid && confirmed && <p className="pos small">✅ Settled</p>}
          </div>
        );
      })}
      {anySettled > 0 && transfers.length === 0 && (
        <p className="pos small">All {anySettled} transfer(s) confirmed — house is square.</p>
      )}
    </div>
  );
}
