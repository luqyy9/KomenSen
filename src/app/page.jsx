'use client';

import React, { useState } from 'react';
import * as db from '../lib/db.js';
import { balances, billsDueSoon } from '../lib/store.js';
import { RM } from '../lib/money.js';
import AuthScreen from './auth/AuthScreen.jsx';
import GroupsScreen from './groups/GroupsScreen.jsx';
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

// The whole UI re-renders from a version counter; every mutation bumps it.
let notifyListeners = null;

export default function Page() {
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState('home');
  notifyListeners = () => setVersion((v) => v + 1);

  const me = db.currentUser();
  if (!me) return <AuthScreen onAuthed={() => setVersion((v) => v + 1)} />;

  const groups = db.groupsForUser(me.id);
  if (groups.length === 0) {
    return (
      <div className="app">
        <header className="topbar">
          <h1>Housemate Hub</h1>
          <button className="btn ghost small" onClick={() => { db.logout(); setVersion((v) => v + 1); }}>Log out</button>
        </header>
        <main className="view"><GroupsScreen me={me} refresh={notifyListeners} embedded /></main>
      </div>
    );
  }

  let group = db.getGroup(me.lastGroupId);
  if (!group || !group.members.some((m) => m.userId === me.id)) {
    group = groups.find((g) => g.members.some((m) => m.userId === me.id && !m.moveOut)) || groups[0];
  }

  const switchGroup = (gid) => {
    db.updateUser(me.id, { lastGroupId: gid });
    setTab('home');
    setVersion((v) => v + 1);
  };

  const bal = balances(group);
  const reminders = billsDueSoon(group);

  const ctx = { me, group, groups, refresh: notifyListeners, switchGroup, go: setTab };

  return (
    <div className="app">
      <header className="topbar">
        <h1>Housemate Hub</h1>
        <div className="row btnrow" style={{ gap: 8 }}>
          <button className="btn ghost small" onClick={() => { db.logout(); setVersion((v) => v + 1); }}>Log out</button>
        </div>
      </header>

      <div className="groupbar">
        <select value={group.id} onChange={(e) => switchGroup(e.target.value)} className="groupselect">
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
        <button className="btn ghost small" onClick={() => setTab('groups')}>My Groups</button>
      </div>

      {reminders.map((r) => (
        <div key={r.id} className="reminder">
          ⚠ {r.type} bill of {RM(r.totalSen)} is due in {r.daysLeft} day{r.daysLeft === 1 ? '' : 's'}
        </div>
      ))}

      <main className="view">
        {tab === 'groups' && <GroupsScreen me={me} refresh={notifyListeners} currentGroupId={group.id} onSwitch={switchGroup} />}
        {tab === 'home' && <Home {...ctx} bal={bal} />}
        {tab === 'receipt' && <ReceiptTab {...ctx} />}
        {tab === 'bills' && <BillsTab {...ctx} />}
        {tab === 'settle' && <SettleTab {...ctx} bal={bal} />}
        {tab === 'money' && <MoneyTab {...ctx} />}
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
