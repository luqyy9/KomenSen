'use client';

import React, { useState, useEffect } from 'react';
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

export default function Page() {
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState('home');
  const [me, setMe] = useState(undefined); // undefined = loading, null = logged out
  const [groups, setGroups] = useState([]);

  const refresh = () => {
    setVersion((v) => v + 1);
    // watchUser only fires on auth changes, so re-fetch the profile after our
    // own writes (income, personal spends). The me?.id guard keeps the
    // auth-callback path — where me is not yet set — safe.
    if (me?.id) db.getProfile(me.id).then(setMe).catch(() => {});
  };

  useEffect(() => db.watchUser((u) => { setMe(u); refresh(); }), []);

  // Reload groups whenever auth state or version changes.
  useEffect(() => {
    if (!me) return;
    let alive = true;
    (async () => {
      try {
        const g = await db.groupsForUser(me.id);
        await db.loadUsersByIds(g.flatMap((gr) => gr.members.map((m) => m.userId)));
        if (alive) setGroups(g);
      } catch (err) {
        // A query still in flight when the session ends is expected to be
        // denied; only surface failures that happen while the page is live.
        if (alive) console.error('Could not load groups', err);
      }
    })();
    return () => { alive = false; };
  }, [me, version]);

  if (me === undefined) {
    return <div className="app"><main className="view"><p className="muted">Loading…</p></main></div>;
  }
  if (!me) return <AuthScreen onAuthed={refresh} />;

  if (groups.length === 0) {
    return (
      <div className="app">
        <header className="topbar">
          <h1>KomenSen</h1>
          <button className="btn ghost small" onClick={async () => { await db.logout(); refresh(); }}>Log out</button>
        </header>
        <main className="view"><GroupsScreen me={me} refresh={refresh} embedded /></main>
      </div>
    );
  }

  let group = groups.find((g) => g.id === me.lastGroupId);
  if (!group || !group.members.some((m) => m.userId === me.id)) {
    group = groups.find((g) => g.members.some((m) => m.userId === me.id && !m.moveOut)) || groups[0];
  }

  const switchGroup = async (gid) => {
    await db.updateUser(me.id, { lastGroupId: gid });
    setTab('home');
    refresh();
  };

  const bal = balances(group);
  const reminders = billsDueSoon(group);

  const ctx = { me, group, groups, refresh, switchGroup, go: setTab };

  return (
    <div className="app">
      <header className="topbar">
        <h1>KomenSen</h1>
        <div className="row btnrow" style={{ gap: 8 }}>
          <button className="btn ghost small" onClick={async () => { await db.logout(); refresh(); }}>Log out</button>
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
        {tab === 'groups' && <GroupsScreen me={me} refresh={refresh} currentGroupId={group.id} onSwitch={switchGroup} />}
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
