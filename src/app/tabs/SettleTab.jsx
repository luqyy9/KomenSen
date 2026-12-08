'use client';

import React from 'react';
import { RM } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { houseTransfers } from '../../lib/store.js';
import EmptyState from '../../components/EmptyState.jsx';

export default function SettleTab({ me, group, refresh, bal }) {
  const transfers = houseTransfers(group);
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');

  // Two-step settlement. Only the current transfer's from/to/amountSen is
  // sent: db marks (or confirms) the pair's open settlement record matched on
  // those fields, and the confirmed payment folds into balances() on refresh.
  const markPaid = async (t) => {
    await db.markTransferPaid(group.id, { from: t.from, to: t.to, amountSen: t.amountSen });
    refresh();
  };

  const confirm = async (t) => {
    await db.confirmTransfer(group.id, { from: t.from, to: t.to, amountSen: t.amountSen });
    refresh();
  };

  const anySettled = group.settlements.filter((s) => s.paidByDebtor && s.confirmedByCreditor).length;

  return (
    <div>
      <h2>Settle</h2>
      <p className="muted sm">All receipts and bills in {group.name} are netted into one balance per person. The largest debtor pays the largest creditor to minimise transfers. No real payments are processed.</p>

      <div className="grid">
        <div className="s5">
          <h3>Balances</h3>
          <div className="card">
            {group.members.map((m) => (
              <div key={m.userId} className="row">
                <span>{userName(m.userId)}</span>
                <strong className={bal[m.userId] > 0 ? 'pos' : bal[m.userId] < 0 ? 'neg' : ''}>{RM(bal[m.userId])}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="s7">
          <h3>Transfers</h3>
          {transfers.length === 0 && (
            <div className="card">
              <EmptyState art="settled" title="All settled up">
                Nobody owes anybody right now. Nice.
              </EmptyState>
            </div>
          )}
          {transfers.map((t) => {
            return (
              <div key={t.from + '>' + t.to} className="card">
                <div className="row free">
                  <strong>{userName(t.from)} → {userName(t.to)}</strong>
                  <strong>{RM(t.amountSen)}</strong>
                </div>
                <div className="btns" style={{ marginTop: 12 }}>
                  <button className={'btn sm' + (t.paidByDebtor ? ' marked' : '')}
                    style={{ flex: 1 }}
                    onClick={() => markPaid(t)}
                    disabled={t.paidByDebtor}>
                    {t.from === me.id ? 'Mark paid' : `${userName(t.from)} taps "Mark paid"`}
                  </button>
                  <button className={'btn sm p' + (t.confirmedByCreditor ? ' marked' : '')}
                    style={{ flex: 1 }}
                    onClick={() => confirm(t)}
                    disabled={!t.paidByDebtor || t.confirmedByCreditor}>
                    {t.to === me.id ? 'Confirm' : `${userName(t.to)} taps "Confirm"`}
                  </button>
                </div>
                {t.paidByDebtor && t.confirmedByCreditor && <p className="pos sm" style={{ marginTop: 8 }}>Settled</p>}
              </div>
            );
          })}
          {anySettled > 0 && transfers.length === 0 && (
            <p className="pos sm">All {anySettled} transfer(s) confirmed — house is square.</p>
          )}
        </div>
      </div>
    </div>
  );
}
