'use client';

import React from 'react';
import { RM } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { computeSettlements } from '../../lib/store.js';

export default function SettleTab({ me, group, refresh, bal }) {
  const transfers = computeSettlements(bal);
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  const getFlag = (from, to, field) =>
    group.settlements.find((s) => s.from === from && s.to === to)?.[field] || false;

  const setFlag = async (t, field) => {
    const g = await db.getGroup(group.id);
    let rec = g.settlements.find((s) => s.from === t.from && s.to === t.to);
    if (!rec) {
      rec = { id: db.uid('s_'), from: t.from, to: t.to, amountSen: t.amountSen, paidByDebtor: false, confirmedByCreditor: false };
      g.settlements.push(rec);
    }
    rec[field] = true;
    await db.saveGroup(g);
    refresh();
  };

  const anySettled = group.settlements.filter((s) => s.paidByDebtor && s.confirmedByCreditor).length;

  return (
    <div>
      <h2>Settle</h2>
      <p className="muted small">All receipts and bills in {group.name} are netted into one balance per person. The largest debtor pays the largest creditor to minimise transfers. No real payments are processed.</p>

      <h3>Balances</h3>
      <div className="card">
        {group.members.map((m) => (
          <div key={m.userId} className="row">
            <span>{userName(m.userId)}</span>
            <strong className={bal[m.userId] > 0 ? 'pos' : bal[m.userId] < 0 ? 'neg' : ''}>{RM(bal[m.userId])}</strong>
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
              <strong>{userName(t.from)} → {userName(t.to)}</strong>
              <strong>{RM(t.amountSen)}</strong>
            </div>
            <div className="row btnrow">
              <button className={'btn pick' + (paid ? ' selected' : '')}
                onClick={() => setFlag(t, 'paidByDebtor')}
                disabled={paid}>
                {t.from === me.id ? 'Mark paid' : `${userName(t.from)} taps "Mark paid"`}
              </button>
              <button className={'btn pick' + (confirmed ? ' selected' : '')}
                onClick={() => setFlag(t, 'confirmedByCreditor')}
                disabled={!paid || confirmed}>
                {t.to === me.id ? 'Confirm' : `${userName(t.to)} taps "Confirm"`}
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
