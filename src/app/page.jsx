'use client';

import React, { useState } from 'react';
import { load, resetDemo, balances, billsDueSoon } from '../lib/store.js';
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
  const [state, setState] = useState(load);

  const update = (fn) => setState((s) => fn(structuredClone(s)));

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
