'use client';

import React, { useEffect, useState } from 'react';
import { load, save, resetDemo, balances, billsDueSoon } from '../lib/store.js';
import { RM } from '../lib/money.js';
import Home from './tabs/Home.jsx';
import ReceiptTab from './tabs/ReceiptTab.jsx';
import BillsTab from './tabs/BillsTab.jsx';
import SettleTab from './tabs/SettleTab.jsx';
import MoneyTab from './tabs/MoneyTab.jsx';

const TABS = [
  ['home', 'Home'],
  ['receipt', 'Receipt'],
  ['bills', 'Bills'],
  ['settle', 'Settle'],
  ['money', 'My Money'],
];

export default function Page() {
  const [tab, setTab] = useState('home');
  const [state, setState] = useState(null);

  // localStorage only exists after mount. Rendering the same shell on the server
  // and the first client paint avoids hydration mismatches for returning users.
  useEffect(() => {
    // Client-only data: localStorage cannot be read during render or hydration.
    // oxlint-disable-next-line react/set-state-in-effect
    setState(load());
  }, []);

  const update = (fn) => setState((s) => {
    const next = fn(structuredClone(s));
    save(next);
    return next;
  });

  if (!state) {
    return (
      <div className="app">
        <header className="topbar">
          <h1>SelfDuit</h1>
        </header>
        <main className="view" />
      </div>
    );
  }

  const bal = balances(state);
  const reminders = billsDueSoon(state);

  return (
    <div className="app">
      <header className="topbar">
        <h1>SelfDuit</h1>
        <button className="btn ghost small" onClick={resetDemo}>Reset demo</button>
      </header>

      {reminders.map((r) => (
        <div key={r.id} className="reminder">
          ⚠ {r.type} bill of {RM(r.totalSen)} is due in {r.daysLeft} day{r.daysLeft === 1 ? '' : 's'}
        </div>
      ))}

      <main className="view">
        {tab === 'home' && <Home state={state} update={update} bal={bal} go={setTab} />}
        {tab === 'receipt' && <ReceiptTab state={state} update={update} />}
        {tab === 'bills' && <BillsTab state={state} update={update} />}
        {tab === 'settle' && <SettleTab state={state} update={update} bal={bal} />}
        {tab === 'money' && <MoneyTab state={state} update={update} />}
      </main>

      <nav className="tabbar">
        {TABS.map(([id, label]) => (
          <button key={id} className={'tab' + (tab === id ? ' active' : '')} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
