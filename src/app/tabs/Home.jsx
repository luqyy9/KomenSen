'use client';

import React from 'react';
import { RM } from '../../lib/money.js';
import { myMoneySummary } from '../../lib/store.js';

export default function Home({ state, bal, go }) {
  const sum = myMoneySummary(state);
  return (
    <div>
      <h2>Home</h2>
      <p className="muted">House: A (me), B, C</p>

      <h3>Balances</h3>
      <div className="card">
        {state.members.map((m) => (
          <div key={m} className="row">
            <span>{m === state.me ? m + ' (me)' : m}</span>
            <strong className={bal[m] > 0 ? 'pos' : bal[m] < 0 ? 'neg' : ''}>
              {bal[m] === 0 ? 'RM0.00' : (bal[m] > 0 ? '+' : '') + RM(bal[m]).replace('RM', 'RM ')}
            </strong>
          </div>
        ))}
        <p className="muted small">+ means others owe you; − means you owe.</p>
      </div>

      <h3>My money snapshot</h3>
      <div className="card">
        <div className="row"><span>Safe to spend / day</span><strong>{RM(sum.safePerDay)}</strong></div>
        <div className="row"><span>Income (month)</span><span>{RM(sum.income)}</span></div>
        <div className="row"><span>Days left</span><span>{sum.daysLeft}</span></div>
      </div>

      <button className="btn big" onClick={() => go('receipt')}>+ Split a receipt</button>
      <button className="btn big" onClick={() => go('bills')}>+ Add a bill</button>
      <button className="btn big" onClick={() => go('settle')}>Settle up</button>
      <button className="btn big" onClick={() => go('money')}>My Money</button>
    </div>
  );
}
