'use client';

import React from 'react';
import { RM } from '../../lib/money.js';
import * as db from '../../lib/db.js';
import { myMoneySummary, activeMembers, todayISO } from '../../lib/store.js';
import { applyLeave } from '../../lib/membership.js';

export default function Home({ me, group, groups, refresh, go, bal }) {
  const userName = (id) => (db.getDB().users[id] || { name: '?' }).name + (id === me.id ? ' (me)' : '');
  const active = activeMembers(group);
  const sum = myMoneySummary(me, groups, group); // safe-to-spend across ALL groups
  const myBal = bal[me.id] || 0;

  const leave = async () => {
    if (myBal !== 0) {
      alert(myBal > 0
        ? 'The house still owes you RM' + (myBal / 100).toFixed(2) + '. Settle up before leaving.'
        : 'You still owe RM' + (-myBal / 100).toFixed(2) + '. Settle up before leaving.');
      return;
    }
    if (!confirm(`Leave "${group.name}"? Your past shares stay in old bills.`)) return;
    const res = await db.leaveGroup(me.id, group.id);
    if (res.error) return;
    const left = applyLeave(res.group, me.id, todayISO());
    if (left.error) { alert(left.error); return; }
    try {
      await db.saveGroup(left.group, res.group);
    } catch {
      alert('Could not leave the house — please try again.');
      return;
    }
    refresh();
  };

  return (
    <div>
      <h2>Home</h2>
      <p className="muted">House: {group.name} — {active.length} active of {group.members.length} member(s)</p>

      <h3>Balances</h3>
      <div className="card">
        {group.members.map((m) => (
          <div key={m.userId} className="row">
            <span>{userName(m.userId)} {!m.moveOut ? '' : '· moved out'}</span>
            <strong className={bal[m.userId] > 0 ? 'pos' : bal[m.userId] < 0 ? 'neg' : ''}>
              {bal[m.userId] === 0 ? 'RM0.00' : (bal[m.userId] > 0 ? '+' : '') + RM(bal[m.userId]).replace('RM', 'RM ')}
            </strong>
          </div>
        ))}
        <p className="muted small">+ means others owe you; − means you owe.</p>
      </div>

      <h3>My money snapshot (all my groups)</h3>
      <div className="card">
        <div className="row"><span>Safe to spend / day</span><strong>{RM(sum.safePerDay)}</strong></div>
        <div className="row"><span>Income (month)</span><span>{RM(sum.income)}</span></div>
        <div className="row"><span>Days left</span><span>{sum.daysLeft}</span></div>
      </div>

      <button className="btn big" onClick={() => go('receipt')}>+ Split a receipt</button>
      <button className="btn big" onClick={() => go('bills')}>+ Add a bill</button>
      <button className="btn big" onClick={() => go('settle')}>Settle up</button>
      <button className="btn ghost big" onClick={leave}>Leave this house</button>
    </div>
  );
}
